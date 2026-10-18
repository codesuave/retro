import "server-only";
import { revealSection } from "./private-drafts";
import { drainOutbox, enqueueRoomEvent } from "./realtime-outbox";
import { isFacilitator } from "./journey-model";
import { newJourney } from "./journey";
import { createHash } from "node:crypto";
import { Rest } from "ably";
import { Liveblocks } from "@liveblocks/node";
import type { PoolClient } from "pg";
import pool from "./db";
import type { SessionUser } from "./session";
import { getBoardStats, normalizeSnapshot } from "./retro";
import { applyRoomCommand, defaultRoomState, normalizeRoomState, projectRoomState, roomSnapshot, RoomError, type RoomBootstrap, type RoomCommand, type RoomState } from "./realtime-model";
type Board = {
    id: string;
    slug: string;
    title: string;
    group_id: string;
    creator_user_id: string | null;
};
type Realtime = {
    provider: "ably" | "liveblocks";
    epoch: number;
    revision: number;
    state_json: string;
};
export function maxParticipants() {
    const n = Number(process.env.RETRO_MAX_PARTICIPANTS ?? 50);
    if (!Number.isInteger(n) || n < 1 || n > 10000)
        throw new RoomError(500, "Invalid RETRO_MAX_PARTICIPANTS");
    return n;
}
export function newRoomProvider() {
    const p = process.env.RETRO_REALTIME_PROVIDER ?? "ably";
    if (p !== "ably" && p !== "liveblocks")
        throw new RoomError(500, "Invalid RETRO_REALTIME_PROVIDER");

    return p;
}
export function realtimeError(error: unknown) {
    if (error instanceof RoomError)
        return Response.json({ error: error.message }, { status: error.status });
    console.error("[realtime] request failed");
    return Response.json({ error: "Realtime request failed" }, { status: 500 });
}
export async function authorizedBoard(client: PoolClient, slug: string, user: SessionUser) {
    const { rows } = await client.query<Board>(`SELECT b.id,b.slug,b.title,b.group_id,b.creator_user_id FROM boards b WHERE b.slug=$1 FOR UPDATE`, [slug]);
    const board = rows[0];
    if (!board)
        throw new RoomError(404, "Board not found");
    const membership = await client.query<{
        role: string;
    }>("SELECT role FROM memberships WHERE group_id=$1 AND user_id=$2 FOR SHARE", [board.group_id, user.id]);
    if (!membership.rows[0])
        throw new RoomError(403, "Forbidden");
    return { board, groupRole: membership.rows[0].role };
}
export async function readRealtime(client: PoolClient, board: Board) {
    return (await client.query<Realtime>("SELECT provider,epoch,revision,state_json FROM board_realtime_state WHERE board_id=$1 FOR UPDATE", [board.id])).rows[0];
}
export async function privateActivity(client: PoolClient, boardId: string) {
    const result = await client.query<{ category: "well" | "didnt"; count: string }>(`SELECT d.category,COUNT(*)::text AS count FROM board_private_drafts d WHERE d.board_id=$1 AND d.deleted_at IS NULL AND d.category IN ('well','didnt') AND d.submitted=TRUE AND LENGTH(TRIM(d.text))>0 AND NOT EXISTS (SELECT 1 FROM board_frozen_drafts f WHERE f.board_id=d.board_id AND f.author_id=d.author_id AND f.draft_id=d.id AND f.revealed=TRUE) GROUP BY d.category`, [boardId]);
    return { well: 0, didnt: 0, ...Object.fromEntries(result.rows.map(row => [row.category, Number(row.count)])) } as { well: number; didnt: number };
}
async function admit(client: PoolClient, board: Board, user: SessionUser, now: number) {
    await client.query("DELETE FROM board_realtime_leases WHERE board_id=$1 AND expires_at <= $2", [board.id, now]);
    const existing = await client.query("SELECT 1 FROM board_realtime_leases WHERE board_id=$1 AND user_id=$2", [board.id, user.id]);
    if (!existing.rows.length) {
        const count = await client.query<{
            count: number;
        }>("SELECT COUNT(*)::integer AS count FROM board_realtime_leases WHERE board_id=$1", [board.id]);
        if (count.rows[0].count >= maxParticipants())
            throw new RoomError(429, "This room has reached its participant limit");
    }
    await client.query("INSERT INTO board_realtime_leases (board_id,user_id,expires_at) VALUES($1,$2,$3) ON CONFLICT(board_id,user_id) DO UPDATE SET expires_at=EXCLUDED.expires_at", [board.id, user.id, now + 60000]);
}
export function bootstrap(board: Board, row: Realtime | undefined, state: RoomState, now: number): RoomBootstrap {
    const physical = `retro-v2:${board.id}:${row?.epoch ?? 0}`;
    return { mode: row ? "managed" : "legacy", provider: row?.provider ?? "liveblocks", epoch: Number(row?.epoch ?? 0), revision: Number(row?.revision ?? 0), state: projectRoomState(state, now), serverTime: now, roomId: row ? physical : board.slug, channel: physical, maxParticipants: maxParticipants() };
}
export async function getRoomBootstrap(slug: string, user: SessionUser, admission = true): Promise<RoomBootstrap> {
    const client = await pool.connect();
    let result!: RoomBootstrap;
    let boardId = "";
    try {
        await client.query("BEGIN");
        const { board, groupRole } = await authorizedBoard(client, slug, user);
        boardId = board.id;
        const row = await readRealtime(client, board);
        const now = Date.now();
        let state: RoomState;
        if (row) {
            const stored = JSON.parse(row.state_json) as { journey?: { activity?: { well?: unknown; didnt?: unknown }; revealEnabled?: { well?: unknown; didnt?: unknown } } };
            state = normalizeRoomState(stored);
            // Opt managed rooms into private writing and backfill content-free counts
            // once. Existing public cards and private draft text remain untouched.
            const needsPrivateWritingMigration = !stored.journey || !Number.isSafeInteger(stored.journey.activity?.well) || !Number.isSafeInteger(stored.journey.activity?.didnt) || typeof stored.journey.revealEnabled?.well !== 'boolean' || typeof stored.journey.revealEnabled?.didnt !== 'boolean';
            const activity = await privateActivity(client, board.id);
            if (needsPrivateWritingMigration || state.journey?.activity.well !== activity.well || state.journey?.activity.didnt !== activity.didnt) {
                state = { ...state, journey: { ...(state.journey ?? newJourney()), activity } };
                row.revision = Number(row.revision) + 1;
                await client.query("UPDATE board_realtime_state SET state_json=$1,revision=$2,updated_at=$3 WHERE board_id=$4", [JSON.stringify(state), row.revision, now, board.id]);
                await writeRoomProjections(client, board, state, now);
                await enqueueRoomEvent(client, board.id, bootstrap(board, row, state, now), needsPrivateWritingMigration ? "journey.enabled" : "journey.activity");
            }
            if (admission)
                await admit(client, board, user, now);
        }
        else {
            const snapshot = (await client.query<{
                state_json: string;
            }>("SELECT state_json FROM board_snapshots WHERE board_id=$1", [board.id])).rows[0];
            const s = normalizeSnapshot(snapshot ? JSON.parse(snapshot.state_json) : null, board.creator_user_id ?? user.id);
            state = { ...defaultRoomState(board.title, s.access.authorId, s.notes, s.themeId), settings: s.settings, access: s.access };
        }
        await client.query("COMMIT");
        result = { ...bootstrap(board, row, state, now), canFacilitate: isFacilitator(state, { id: user.id, name: user.name, groupRole }) };
    }
    catch (error) {
        await client.query("ROLLBACK");
        throw error;
    }
    finally {
        client.release();
    }
    await drainOutbox({ boardId }).catch(() => undefined);
    return result;
}
export async function writeRoomProjections(client: PoolClient, board: Board, state: RoomState, now: number) {
    const s = getBoardStats(state.notes);
    await client.query("UPDATE boards SET title=$1,updated_at=$2 WHERE id=$3", [state.title, now, board.id]);
    await client.query(`INSERT INTO board_snapshots(board_id,board_slug,group_id,state_json,note_count,well_count,didnt_count,action_count,open_action_count,completed_action_count,carried_action_count,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12) ON CONFLICT(board_id) DO UPDATE SET state_json=EXCLUDED.state_json,note_count=EXCLUDED.note_count,well_count=EXCLUDED.well_count,didnt_count=EXCLUDED.didnt_count,action_count=EXCLUDED.action_count,open_action_count=EXCLUDED.open_action_count,completed_action_count=EXCLUDED.completed_action_count,carried_action_count=EXCLUDED.carried_action_count,updated_at=EXCLUDED.updated_at`, [board.id, board.slug, board.group_id, JSON.stringify(roomSnapshot(state)), s.noteCount, s.wellCount, s.didntCount, s.actionCount, s.openActionCount, s.completedActionCount, s.carriedActionCount, now]);
    await client.query("DELETE FROM board_admins WHERE board_id=$1", [board.id]);
    for (const id of new Set([state.access.authorId, ...state.access.admins]))
        await client.query("INSERT INTO board_admins(board_id,user_id,created_at) VALUES($1,$2,$3)", [board.id, id, now]);
}
function stable(value: unknown): string {
    if (Array.isArray(value))
        return `[${value.map(stable).join(",")}]`;
    if (value && typeof value === "object")
        return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
    return JSON.stringify(value);
}
export async function executeRoomCommand(slug: string, user: SessionUser, input: {
    commandId: string;
    epoch: number;
    command: RoomCommand;
}) {
    const client = await pool.connect();
    let result: RoomBootstrap;
    let boardId = "";
    try {
        await client.query("BEGIN");
        const { board, groupRole } = await authorizedBoard(client, slug, user);
        boardId = board.id;
        const row = await readRealtime(client, board);
        if (!row) throw new RoomError(409, "Migrate this legacy board to managed storage before starting a journey");
        if (Number(row.epoch) !== input.epoch)
            throw new RoomError(409, "Room provider changed. Refresh and retry.");
        const now = Date.now();
        await admit(client, board, user, now);
        const hash = createHash("sha256").update(stable(input.command)).digest("hex");
        const prior = (await client.query<{
            payload_hash: string;
        }>("SELECT payload_hash FROM board_realtime_commands WHERE board_id=$1 AND actor_id=$2 AND command_id=$3", [board.id, user.id, input.commandId])).rows[0];
        const current = normalizeRoomState(JSON.parse(row.state_json));
        let next = current;
        if (prior) {
            if (prior.payload_hash !== hash)
                throw new RoomError(409, "Command ID already used for different content");
        }
        else {
            if (input.command.type === "admin.set" || (input.command.type === "note.action" && input.command.details.ownerId)) {
                const target = input.command.type === "admin.set" ? input.command.userId : input.command.details.ownerId;
                const member = (await client.query("SELECT 1 FROM memberships WHERE user_id=$1 AND group_id=$2 FOR SHARE", [target, board.group_id])).rows[0];
                if (!member)
                    throw new RoomError(400, "Target user is not a group member");
            }
            next = applyRoomCommand(current, input.command, { id: user.id, name: user.name, groupRole }, now);
            if (input.command.type.startsWith("note.")) {
                next = { ...next, notes: next.notes.map(note => {
                    const previous = current.notes.find(n => n.id === note.id);
                    return JSON.stringify(previous) === JSON.stringify(note) ? note : { ...note, version: (previous?.version ?? 0) + 1 };
                }) };
            }
            if (input.command.type === "journey.reveal") next = await revealSection(client, board.id, next, input.command.category);
            if (input.command.type === "journey.reveal.set" && input.command.enabled) next = await revealSection(client, board.id, next, input.command.category, { allowEmpty: true, incrementVersion: false });
            if (input.command.type.startsWith("commitment.")) {
                const noteId = "noteId" in input.command ? input.command.noteId : "";
                const note = next.notes.find(n => n.id === noteId);
                if (note?.commitment?.ownerId) {
                    const owner = (await client.query<{name:string}>("SELECT u.name FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.group_id=$1 AND m.user_id=$2 FOR SHARE", [board.group_id, note.commitment.ownerId])).rows[0];
                    if (!owner) throw new RoomError(400, "Target user is not a group member");
                    note.commitment.ownerName = owner.name;
                    note.ownerId = note.commitment.ownerId;
                    note.ownerName = owner.name;
                } else if (note?.commitment) { delete note.ownerId; delete note.ownerName; }
            }
            if (JSON.stringify(next) !== JSON.stringify(current)) {
                row.revision = Number(row.revision) + 1;
                await client.query("UPDATE board_realtime_state SET state_json=$1,revision=$2,updated_at=$3 WHERE board_id=$4", [JSON.stringify(next), row.revision, now, board.id]);
                await writeRoomProjections(client, board, next, now);
                const entityId = "noteId" in input.command ? input.command.noteId : undefined;
                const entity = next.notes.find(n => n.id === entityId);
                const revealPosition = input.command.type === "journey.reveal" || (input.command.type === "journey.reveal.set" && input.command.enabled) ? next.journey?.queues[input.command.category]?.revealed : undefined;
                await enqueueRoomEvent(client, board.id, bootstrap(board, row, next, now), input.command.type, input.command.type.startsWith("commitment.") ? entity?.commitment?.version : entity?.version ?? next.journey?.version, revealPosition);
            }
            await client.query("INSERT INTO board_realtime_commands(board_id,actor_id,command_id,payload_hash,result_revision,created_at) VALUES($1,$2,$3,$4,$5,$6)", [board.id, user.id, input.commandId, hash, row.revision, now]);
        }
        result = { ...bootstrap(board, row, next, now), canFacilitate: isFacilitator(next, { id: user.id, name: user.name, groupRole }) };
        await client.query("COMMIT");
    }
    catch (error) {
        await client.query("ROLLBACK");
        throw error;
    }
    finally {
        client.release();
    }
    await drainOutbox({ boardId }).catch(() => undefined);
    return result;
}
export async function publishRoomChange(room: RoomBootstrap) {
    const event = { type: "board.changed", epoch: room.epoch, revision: room.revision };
    if (room.provider === "ably") {
        if (!process.env.ABLY_API_KEY)
            throw new Error("Missing ABLY_API_KEY");
        await new Rest(process.env.ABLY_API_KEY).channels.get(room.channel).publish("board.changed", event);
    }
    else {
        if (!process.env.LIVEBLOCKS_SECRET_KEY)
            throw new Error("Missing LIVEBLOCKS_SECRET_KEY");
        await new Liveblocks({ secret: process.env.LIVEBLOCKS_SECRET_KEY }).broadcastEvent(room.roomId, event);
    }
}
export async function isManagedBoard(boardId: string) {
    return Boolean((await pool.query("SELECT 1 FROM board_realtime_state WHERE board_id=$1", [boardId])).rows.length);
}
