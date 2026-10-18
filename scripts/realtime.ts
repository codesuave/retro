import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";
import { Liveblocks } from "@liveblocks/node";
import { Pool } from "pg";
import { convertRoomExport, storageHash, type RoomExport } from "../lib/realtime-migration";
import { getBoardStats } from "../lib/retro";

loadEnvConfig(process.cwd());
const args = process.argv.slice(2);
const operation = args[0];
const flag = (name: string) => args.includes(`--${name}`);
function option(name: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}
function required(name: string): string {
  const value = option(name);
  if (!value || value.startsWith("--")) throw new Error(`Missing --${name}.`);
  return value;
}
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the target Neon database; secrets are never printed.");
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const liveblocks = process.env.LIVEBLOCKS_SECRET_KEY ? new Liveblocks({ secret: process.env.LIVEBLOCKS_SECRET_KEY }) : null;
const tableExists = async () => (await db.query("SELECT to_regclass('board_realtime_state') AS name")).rows[0].name !== null;
function isMissingRoom(error: unknown): boolean {
  return typeof error === "object" && error !== null && "status" in error && error.status === 404;
}

async function exportRoom(slug: string): Promise<RoomExport> {
  if (!liveblocks) throw new Error("Set LIVEBLOCKS_SECRET_KEY to export actual room data.");
  const { rows: boards } = await db.query("SELECT id,slug,title,group_id,creator_user_id FROM boards WHERE slug=$1", [slug]);
  const board = boards[0];
  if (!board) throw new Error("Board not found.");
  if (await tableExists()) {
    const managed = await db.query("SELECT 1 FROM board_realtime_state WHERE board_id=$1", [board.id]);
    if (managed.rowCount) throw new Error("This board is already managed. Its authoritative data is in Neon, not the old Liveblocks room.");
  }
  const snapshot = await db.query("SELECT state_json,updated_at FROM board_snapshots WHERE board_id=$1", [board.id]);
  const admins = await db.query("SELECT user_id FROM board_admins WHERE board_id=$1 ORDER BY user_id", [board.id]);
  let source: RoomExport["liveblocks"] = null;
  try {
    const room = await liveblocks.getRoom(slug);
    const storage = await liveblocks.getStorageDocument(slug, "json");
    const active = await liveblocks.getActiveUsers(slug);
    source = { roomId: slug, room, storage, activeUsers: active.data.length, sha256: storageHash(storage) };
  } catch (error) {
    if (!isMissingRoom(error)) throw error;
  }
  return { format: "retro-room-export-v1", exportedAt: new Date().toISOString(), board, databaseSnapshot: snapshot.rows[0] ?? null, databaseAdmins: admins.rows.map((row) => row.user_id), liveblocks: source };
}

async function audit() {
  const bundle = await exportRoom(required("slug"));
  const output = resolve(required("out"));
  await writeFile(output, JSON.stringify(bundle, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  const converted = convertRoomExport(structuredClone(bundle));
  console.log(JSON.stringify({ export: output, exportedAt: bundle.exportedAt, source: converted.source, liveblocksActiveUsers: bundle.liveblocks?.activeUsers ?? 0, noteCount: converted.state.notes.length, crewCount: Object.keys(converted.state.crew).length, warnings: converted.warnings }, null, 2));
}

async function importRoom() {
  const bundle = JSON.parse(await readFile(resolve(required("file")), "utf8")) as RoomExport;
  const converted = convertRoomExport(structuredClone(bundle));
  const provider = option("provider") ?? "ably";
  if (provider !== "ably" && provider !== "liveblocks") throw new Error("Provider must be ably or liveblocks.");
  console.log(JSON.stringify({ dryRun: !flag("apply"), slug: bundle.board.slug, provider, source: converted.source, noteCount: converted.state.notes.length, crewCount: Object.keys(converted.state.crew).length, warnings: converted.warnings }, null, 2));
  if (!flag("apply")) return;
  if (!flag("acknowledge-maintenance")) throw new Error("Applying requires --acknowledge-maintenance after draining old clients and writable tokens. See docs/ably-migration.md.");
  if (provider === "ably" && !process.env.ABLY_API_KEY) throw new Error("Set ABLY_API_KEY before cutover.");
  if (provider === "liveblocks" && !liveblocks) throw new Error("Set LIVEBLOCKS_SECRET_KEY before cutover.");
  const fresh = await exportRoom(bundle.board.slug);
  if (fresh.board.id !== bundle.board.id || fresh.board.group_id !== bundle.board.group_id || fresh.board.creator_user_id !== bundle.board.creator_user_id) throw new Error("Export ownership does not match the target database.");
  if ((fresh.liveblocks?.activeUsers ?? 0) !== 0) throw new Error("Liveblocks room still has active users. Refusing cutover.");
  if (storageHash(fresh.liveblocks?.storage ?? null) !== storageHash(bundle.liveblocks?.storage ?? null)) throw new Error("Liveblocks storage changed since export. Export again.");
  if (JSON.stringify(fresh.databaseAdmins) !== JSON.stringify(bundle.databaseAdmins)) throw new Error("Database permissions changed since export. Export again.");
  if (!bundle.liveblocks && JSON.stringify(fresh.databaseSnapshot) !== JSON.stringify(bundle.databaseSnapshot)) throw new Error("Database archive changed since export. Export again.");
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(await readFile(resolve("schema.sql"), "utf8"));
    const board = await client.query("SELECT id FROM boards WHERE id=$1 AND slug=$2 FOR UPDATE", [bundle.board.id, bundle.board.slug]);
    if (!board.rowCount) throw new Error("Board was removed during migration.");
    const now = Date.now();
    await client.query("INSERT INTO board_realtime_state(board_id,provider,epoch,revision,state_json,updated_at) VALUES($1,$2,1,1,$3,$4)", [bundle.board.id, provider, JSON.stringify(converted.state), now]);
    await client.query("UPDATE boards SET title=$1,updated_at=$2 WHERE id=$3", [converted.state.title, now, bundle.board.id]);
    const stats = getBoardStats(converted.state.notes);
    const snapshot = { notes: converted.state.notes, themeId: converted.state.themeId, settings: converted.state.settings, access: converted.state.access };
    await client.query(`INSERT INTO board_snapshots(board_id,board_slug,group_id,state_json,note_count,well_count,didnt_count,action_count,open_action_count,completed_action_count,carried_action_count,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12) ON CONFLICT(board_id) DO UPDATE SET state_json=EXCLUDED.state_json,note_count=EXCLUDED.note_count,well_count=EXCLUDED.well_count,didnt_count=EXCLUDED.didnt_count,action_count=EXCLUDED.action_count,open_action_count=EXCLUDED.open_action_count,completed_action_count=EXCLUDED.completed_action_count,carried_action_count=EXCLUDED.carried_action_count,updated_at=EXCLUDED.updated_at`,
    [bundle.board.id, bundle.board.slug, bundle.board.group_id, JSON.stringify(snapshot), stats.noteCount, stats.wellCount, stats.didntCount, stats.actionCount, stats.openActionCount, stats.completedActionCount, stats.carriedActionCount, now]);
    await client.query("COMMIT");
    console.log("Imported. The original Liveblocks room and raw export remain preserved. Reload the board to join its managed transport.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function switchProvider() {
  const slug = required("slug");
  const provider = required("provider");
  if (provider !== "ably" && provider !== "liveblocks") throw new Error("Provider must be ably or liveblocks.");
  if (!(await tableExists())) throw new Error("No managed rooms exist yet.");
  const current = await db.query("SELECT r.provider,r.epoch,r.revision,b.id FROM board_realtime_state r JOIN boards b ON b.id=r.board_id WHERE b.slug=$1", [slug]);
  if (!current.rowCount) throw new Error("Legacy room. Export/import first; fallback never reopens old Storage.");
  console.log(JSON.stringify({ dryRun: !flag("apply"), slug, currentProvider: current.rows[0].provider, nextProvider: provider, currentEpoch: current.rows[0].epoch }, null, 2));
  if (!flag("apply")) return;
  if (provider === "ably" && !process.env.ABLY_API_KEY) throw new Error("Set ABLY_API_KEY.");
  if (provider === "liveblocks" && !liveblocks) throw new Error("Set LIVEBLOCKS_SECRET_KEY.");
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM boards WHERE id=$1 FOR UPDATE", [current.rows[0].id]);
    const result = await client.query("UPDATE board_realtime_state SET provider=$1,epoch=epoch+1,revision=revision+1,updated_at=$2 WHERE board_id=$3 AND provider<>$1 RETURNING epoch,revision", [provider, Date.now(), current.rows[0].id]);
    await client.query("COMMIT");
    console.log(result.rowCount ? "Room transport switched. Connected clients reconcile within 15 seconds or on reload. Durable data stays in Neon." : "Already using that provider; no change.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function inventory() {
  if (!liveblocks) throw new Error("Set LIVEBLOCKS_SECRET_KEY.");
  const boards = await db.query("SELECT slug FROM boards");
  const known = new Set(boards.rows.map((board) => board.slug));
  let cursor: string | undefined;
  let count = 0;
  do {
    const page = await liveblocks.getRooms({ limit: 100, startingAfter: cursor });
    for (const room of page.data) {
      console.log(JSON.stringify({ roomId: room.id, matchedBoard: known.has(room.id), managedTransport: room.id.startsWith("retro-v2:") }));
      count++;
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  console.log(`Read ${count} rooms. Orphan rooms are not deleted or skipped silently.`);
}

async function main() { try {
  if (operation === "audit") await audit();
  else if (operation === "import") await importRoom();
  else if (operation === "switch") await switchProvider();
  else if (operation === "inventory") await inventory();
  else throw new Error("Usage: npm run realtime -- audit --slug SLUG --out FILE | import --file FILE [--apply --acknowledge-maintenance] | switch --slug SLUG --provider ably|liveblocks [--apply] | inventory");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Realtime operation failed.");
  process.exitCode = 1;
} finally { await db.end(); } }
void main();
