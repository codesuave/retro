import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import bcrypt from "bcryptjs";
import { readFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), true);

await mkdir(".local", { recursive: true });
const db = await PGlite.create(".local/retro-postgres");
await db.exec(await readFile("schema.sql", "utf8"));
const now = Date.now();
await db.query("INSERT INTO users VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", ["local-owner", "demo@retro.local", "Local Tester", await bcrypt.hash("RetroLocal123!", 10), now]);
await db.query("INSERT INTO groups VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", ["local-team", "Local Team", "LOCALTEST", now]);
await db.query("INSERT INTO memberships VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", ["local-owner", "local-team", "admin", now]);
await db.query("INSERT INTO boards(id,slug,title,group_id,creator_user_id,created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING", ["local-board", "local-demo", "Local Demo Retro", "local-team", "local-owner", now]);
const state = { title: "Local Demo Retro", themeId: "garden", settings: { sortByVotes: false }, access: { authorId: "local-owner", admins: [] }, crew: {}, notes: [], timer: { running: false, remainingMs: 600000, durationMs: 600000, lastTickAt: null, musicOn: false, ownerId: null, ownerConnectionId: null } };
await db.query("INSERT INTO board_realtime_state VALUES($1,'ably',1,0,$2,$3) ON CONFLICT DO NOTHING", ["local-board", JSON.stringify(state), now]);
const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 5544, maxConnections: 20 });
await server.start();
const environment = { ...process.env, RETRO_LOCAL_DATABASE: "true", DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5544/postgres", RETRO_MAX_PARTICIPANTS: process.env.RETRO_MAX_PARTICIPANTS || "50" };
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", "3011"], { stdio: "inherit", env: environment });
console.log(`Local testing: http://localhost:3011 | demo@retro.local / RetroLocal123! | open local-demo. Ably ${environment.ABLY_API_KEY ? "enabled" : "not configured; edits save locally over HTTP"}.`);
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  child.kill("SIGINT");
  await server.stop();
  await db.close();
}
process.on("SIGINT", () => void close());
process.on("SIGTERM", () => void close());
child.on("exit", () => void close());
