import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { PoolClient } from "pg";
import pool from "../lib/db";
import { applyRoomCommand, defaultRoomState, normalizeRoomState, parseRoomCommand, projectRoomState, RoomError } from "../lib/realtime-model";
import { convertRoomExport, storageHash, type RoomExport } from "../lib/realtime-migration";
import { executeRoomCommand, getRoomBootstrap } from "../lib/realtime-server";
import type { SessionUser } from "../lib/session";
import type { RetroNote } from "../lib/retro";

const db = new PGlite();
const isolatedKeys = ["ABLY_API_KEY", "LIVEBLOCKS_SECRET_KEY", "RETRO_MAX_PARTICIPANTS"] as const;
const originalEnvironment = Object.fromEntries(isolatedKeys.map(key => [key, process.env[key]]));
delete process.env.ABLY_API_KEY;
delete process.env.LIVEBLOCKS_SECRET_KEY;
process.env.RETRO_MAX_PARTICIPANTS = "50";
before(async () => { await db.exec(await readFile("schema.sql", "utf8")); });
let connectionTail = Promise.resolve();
const originalConnect = pool.connect;
const originalQuery = pool.query;
pool.connect = async () => {
  let release!: () => void;
  const previous = connectionTail;
  connectionTail = new Promise<void>(resolve => { release = resolve; });
  await previous;
  return {
    async query(sql: string, values?: unknown[]) {
      const result = await db.query(sql, values);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    release
  } as unknown as PoolClient;
};
const oldError = console.error;
console.error = (...values: unknown[]) => {
  if (values[0] !== "[realtime] committed notification failed") oldError(...values);
};
after(async () => {
  for (const key of isolatedKeys) {
    const value = originalEnvironment[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  pool.connect = originalConnect;
  pool.query = originalQuery;
  console.error = oldError;
  await db.close();
  await pool.end();
});

function user(id: string): SessionUser {
  return { id, name: `User ${id}`, email: `${id}@example.test`, groups: [], activeGroup: null };
}
function note(id = "note"): RetroNote {
  return { id, category: "well", text: "A useful retro", authorId: "owner", author: "Owner", avatar: "🌿", color: "#FCA54C", createdAt: 1000, energy: "mid", voters: [], reactions: {} };
}
async function fixture(slug: string, count = 51) {
  const state = defaultRoomState("Retro", "owner", [note()]);
  await db.query("INSERT INTO boards(id,slug,title,group_id,creator_user_id,created_at) VALUES($1,$1,'Retro','group','owner',1)", [slug]);
  await db.query("INSERT INTO board_realtime_state(board_id,provider,epoch,revision,state_json,updated_at) VALUES($1,'ably',1,0,$2,1)", [slug, JSON.stringify(state)]);
  await db.query("INSERT INTO memberships(user_id,group_id,role,created_at) VALUES('owner','group','member',1) ON CONFLICT DO NOTHING");
  for (let index = 0; index < count; index++) {
    await db.query("INSERT INTO memberships(user_id,group_id,role,created_at) VALUES($1,'group','member',1) ON CONFLICT DO NOTHING", [`u${index}`]);
  }
  return state;
}

test("50 simultaneous command requests preserve every actor's votes and reactions in SQL", async () => {
  await fixture("concurrent");
  await Promise.all(Array.from({ length: 50 }, (_, i) => executeRoomCommand("concurrent", user(`u${i}`), { commandId: `vote-${i}`, epoch: 1, command: { type: "note.vote", noteId: "note", enabled: true } })));
  await Promise.all(Array.from({ length: 50 }, (_, i) => executeRoomCommand("concurrent", user(`u${i}`), { commandId: `reaction-${i}`, epoch: 1, command: { type: "note.reaction", noteId: "note", sticker: "✨", enabled: true } })));
  const room = await getRoomBootstrap("concurrent", user("u0"), false);
  assert.equal(room.state.notes[0].voters?.length, 50);
  assert.equal(room.state.notes[0].reactions?.["✨"].length, 50);
  const archive = (await db.query<{ state_json: string }>("SELECT state_json FROM board_snapshots WHERE board_id='concurrent'")).rows[0];
  assert.deepEqual(JSON.parse(archive.state_json).notes, room.state.notes);
  assert.equal(room.revision, 101); // First managed read enables private writing on this legacy room.
  assert.ok(room.state.journey);
});

test("dissatisfied reactions and illustrated stamps persist and toggle per actor", async () => {
  await fixture("stamps");
  for (const sticker of ["😤", "stamp:love", "stamp:needs-work"]) {
    const command = parseRoomCommand({ type: "note.reaction", noteId: "note", sticker, enabled: true });
    const request = { commandId: `stamp-${sticker}`, epoch: 1, command };
    await executeRoomCommand("stamps", user("u0"), request);
    await executeRoomCommand("stamps", user("u0"), request);
  }
  let room = await getRoomBootstrap("stamps", user("u0"), false);
  assert.deepEqual(room.state.notes[0].reactions?.["stamp:love"], ["u0"]);
  assert.deepEqual(room.state.notes[0].reactions?.["😤"], ["u0"]);
  await executeRoomCommand("stamps", user("u1"), { commandId: "other-stamp", epoch: 1, command: { type: "note.reaction", noteId: "note", sticker: "stamp:love", enabled: true } });
  await executeRoomCommand("stamps", user("u0"), { commandId: "remove-stamp", epoch: 1, command: { type: "note.reaction", noteId: "note", sticker: "stamp:love", enabled: false } });
  room = await getRoomBootstrap("stamps", user("u0"), false);
  assert.deepEqual(room.state.notes[0].reactions?.["stamp:love"], ["u1"]);
  assert.throws(() => parseRoomCommand({ type: "note.reaction", noteId: "note", sticker: "stamp:unknown", enabled: true }), RoomError);
});

test("committed commands survive publication failure and retries never apply twice", async () => {
  await fixture("retry");
  const command = { commandId: "stable-retry", epoch: 1, command: { type: "note.add" as const, note: { ...note("new"), authorId: "forged", voters: ["forged"] } } };
  const first = await executeRoomCommand("retry", user("u0"), command);
  const second = await executeRoomCommand("retry", user("u0"), command);
  assert.equal(first.revision, second.revision);
  assert.equal(second.state.notes.filter(n => n.id === "new").length, 1);
  assert.equal(second.state.notes[1].authorId, "u0");
  assert.deepEqual(second.state.notes[1].voters, []);
  await assert.rejects(executeRoomCommand("retry", user("u0"), { ...command, command: { ...command.command, note: note("different") } }), /different content/);
});

test("admission defaults to 50 distinct users; duplicate tabs share a slot", async () => {
  await fixture("admission");
  await Promise.all(Array.from({ length: 50 }, (_, i) => getRoomBootstrap("admission", user(`u${i}`))));
  await getRoomBootstrap("admission", user("u0"));
  await assert.rejects(getRoomBootstrap("admission", user("u50")), (error: unknown) => error instanceof RoomError && error.status === 429);
  await db.query("UPDATE board_realtime_leases SET expires_at=0 WHERE board_id='admission' AND user_id='u0'");
  await getRoomBootstrap("admission", user("u50"));
});

test("membership and management policies use server identity and reject stale epochs", async () => {
  await fixture("auth");
  await assert.rejects(getRoomBootstrap("auth", { ...user("outsider"), groups: [{ id: "group", name: "Fake", code: "fake", role: "admin" }] }), /Forbidden/);
  await assert.rejects(executeRoomCommand("auth", user("u0"), { commandId: "rename", epoch: 1, command: { type: "title.set", value: "Forged rename" } }), /admin required/);
  await assert.rejects(executeRoomCommand("auth", user("u0"), { commandId: "admin", epoch: 1, command: { type: "admin.set", userId: "u0", enabled: true } }), /Creator or group admin/);
  await assert.rejects(executeRoomCommand("auth", user("owner"), { commandId: "grant", epoch: 1, command: { type: "admin.set", userId: "outsider", enabled: true } }), /not a group member/);
  await executeRoomCommand("auth", user("owner"), { commandId: "grant-valid", epoch: 1, command: { type: "admin.set", userId: "u0", enabled: true } });
  await executeRoomCommand("auth", user("u0"), { commandId: "rename-valid", epoch: 1, command: { type: "title.set", value: "New title" } });
  const sql = (await db.query<{ title: string }>("SELECT title FROM boards WHERE id='auth'")).rows[0];
  assert.equal(sql.title, "New title");
  await db.query("UPDATE board_realtime_state SET provider='liveblocks',epoch=2,revision=revision+1 WHERE board_id='auth'");
  await assert.rejects(executeRoomCommand("auth", user("u0"), { commandId: "stale", epoch: 1, command: { type: "note.vote", noteId: "note", enabled: true } }), /provider changed/);
  const room = await getRoomBootstrap("auth", user("u0"), false);
  assert.equal(room.provider, "liveblocks");
  assert.equal(room.state.title, "New title");
  assert.match(room.roomId, /^retro-v2:auth:2$/);
});

test("text conflicts preserve the first edit and expiry needs no owner or shared ticks", async () => {
  await fixture("conflict");
  await executeRoomCommand("conflict", user("u0"), { commandId: "edit1", epoch: 1, command: { type: "note.text", noteId: "note", expectedText: "A useful retro", text: "First edit" } });
  await assert.rejects(executeRoomCommand("conflict", user("u1"), { commandId: "edit2", epoch: 1, command: { type: "note.text", noteId: "note", expectedText: "A useful retro", text: "Second edit" } }), /text changed/);
  const state = applyRoomCommand(defaultRoomState("Retro", "owner"), { type: "timer.start" }, { id: "u0", name: "Member" }, 1000);
  const expired = projectRoomState(state, 601000);
  assert.equal(expired.timer.remainingMs, 0);
  assert.equal(expired.timer.running, false);
  assert.equal(expired.timer.ownerConnectionId, null);
  assert.throws(() => parseRoomCommand({ type: "timer.duration", minutes: -1 }));
  assert.throws(() => normalizeRoomState({}));
});

function legacyExport(): RoomExport {
  const storage = { notes: [{ ...note(), voters: undefined, votes: { oldA: "A", oldB: "B" }, customMetadata: { preserved: true } }], title: { value: "Yesterday" }, theme: { id: "voyage" }, settings: { sortByVotes: true }, access: { authorId: "owner", coAuthors: ["oldA"] }, crew: { oldA: { name: "A", avatar: "🌞", color: "#FCA54C" } }, timer: { running: true, durationMs: 600000, remainingMs: 500000, lastTickAt: 1000, musicOn: true, ownerId: "oldA", ownerConnectionId: 12 } };
  return { format: "retro-room-export-v1", exportedAt: "2026-10-10T00:00:00Z", board: { id: "old", slug: "yesterday", title: "Old database title", group_id: "group", creator_user_id: "owner" }, databaseSnapshot: null, databaseAdmins: ["owner", "oldA"], liveblocks: { roomId: "yesterday", room: {}, storage, activeUsers: 0, sha256: storageHash(storage) } };
}
test("actual legacy-shaped export preserves votes, crew, timer, title and unknown note metadata", () => {
  const bundle = legacyExport();
  const before = JSON.stringify(bundle);
  const result = convertRoomExport(bundle);
  assert.equal(result.state.title, "Yesterday");
  assert.equal(result.state.themeId, "voyage");
  assert.deepEqual(result.state.notes[0].voters, ["oldA", "oldB"]);
  assert.deepEqual(result.state.notes[0].votes, { oldA: "A", oldB: "B" });
  assert.deepEqual((result.state.notes[0] as RetroNote & { customMetadata: unknown }).customMetadata, { preserved: true });
  assert.equal(result.state.crew.oldA.userId, "oldA");
  assert.equal(result.state.timer.musicOn, true);
  assert.equal(result.state.timer.lastTickAt, 1000);
  assert.equal(result.state.timer.ownerConnectionId, null);
  assert.equal(JSON.stringify(bundle), before);
});
test("migration rejects changed checksum, empty/malformed source and duplicate IDs", () => {
  const bundle = legacyExport();
  bundle.liveblocks!.storage.notes = [];
  assert.throws(() => convertRoomExport(bundle), /checksum/);
  const malformed = legacyExport();
  delete malformed.liveblocks!.storage.notes;
  malformed.liveblocks!.sha256 = storageHash(malformed.liveblocks!.storage);
  assert.throws(() => convertRoomExport(malformed), /notes list/);
  const duplicate = legacyExport();
  duplicate.liveblocks!.storage.notes = [note(), note()];
  duplicate.liveblocks!.sha256 = storageHash(duplicate.liveblocks!.storage);
  assert.throws(() => convertRoomExport(duplicate), /duplicate note/);
});

test("30 concurrent side mission players preserve every personal best and reveal latches play in SQL", async () => {
  const initial = await fixture("side-mission-concurrent", 30);
  const { newJourney } = await import('../lib/journey');
  const { replayRunner } = await import('../lib/runner');
  await db.query("UPDATE board_realtime_state SET state_json=$1 WHERE board_id='side-mission-concurrent'", [JSON.stringify({ ...initial, journey: newJourney() })]);
  await Promise.all(Array.from({ length: 30 }, (_, index) => executeRoomCommand("side-mission-concurrent", user(`u${index}`), { commandId: `game-start-${index}`, epoch: 1, command: { type: "game.start", runId: `run-${index}` } })));
  await db.query("UPDATE board_realtime_state SET state_json=jsonb_set(state_json::jsonb,'{sideMission,runs}', (SELECT jsonb_object_agg(key,value || jsonb_build_object('startedAt',(value->>'startedAt')::bigint - 3000)) FROM jsonb_each(state_json::jsonb->'sideMission'->'runs')))::text WHERE board_id='side-mission-concurrent'");
  await Promise.all(Array.from({ length: 30 }, (_, index) => executeRoomCommand("side-mission-concurrent", user(`u${index}`), { commandId: `game-finish-${index}`, epoch: 1, command: { type: "game.finish", runId: `run-${index}`, ticks: 60, jumps: [] } })));
  let current = await getRoomBootstrap("side-mission-concurrent", user("owner"), false);
  assert.equal(Object.keys(current.state.sideMission!.bests).length, 30);
  for (let index = 0; index < 30; index++) {
    const run = current.state.sideMission!.runs[`u${index}`];
    assert.equal(current.state.sideMission!.bests[`u${index}`].score, Math.floor(replayRunner(run.seed, 60, []).distance * 10));
    assert.equal(run.settled, true);
  }
  await assert.rejects(executeRoomCommand("side-mission-concurrent", user("u0"), { commandId: 'forged-run', epoch: 1, command: { type: 'game.finish', runId: 'run-1', ticks: 60, jumps: [] } }), /does not belong/);
  await executeRoomCommand("side-mission-concurrent", user("owner"), { commandId: 'reveal-game', epoch: 1, command: { type: 'journey.reveal.set', category: 'well', enabled: true, expectedVersion: 0 } });
  current = await getRoomBootstrap("side-mission-concurrent", user("u0"), false);
  assert.ok(current.state.sideMission!.closedAt);
  await assert.rejects(executeRoomCommand("side-mission-concurrent", user("u0"), { commandId: 'start-closed-game', epoch: 1, command: { type: 'game.start', runId: 'closed-run' } }), /closed during discussion/);
});
