import pg from "pg";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";

const names = ["Avery Chen", "Jordan Patel", "Morgan Lee", "Riley Tan", "Casey Wong", "Quinn Rivera", "Taylor Kim", "Skyler Singh", "Rowan Park", "Jamie Lim", "Alexis Cruz", "Cameron Wu", "Dakota Shah", "Emerson Ng", "Finley Brooks", "Harper Diaz", "Reese Nakamura", "Sage Wilson", "Charlie Koh", "Peyton Santos"];
const avatars = ["🌿", "🌞", "🌊", "🔥", "✨", "🪴", "🍄", "🦋", "🧠", "🚀"];
const colors = ["#FCA54C", "#F472B6", "#60A5FA", "#34D399", "#A78BFA", "#FB7185", "#FBBF24", "#38BDF8"];
const client = new pg.Client({ connectionString: "postgresql://postgres:postgres@127.0.0.1:5544/postgres" });
await client.connect();
try {
  const board = (await client.query("SELECT id,group_id FROM boards WHERE slug='local-demo'")).rows[0];
  if (!board) throw new Error("Start npm run dev:local first: local-demo is missing.");
  const hash = await bcrypt.hash("RetroLocal123!", 10);
  for (const [index, name] of names.entries()) {
    const number = String(index + 1).padStart(2, "0");
    const id = `local-test-user-${number}`;
    const email = `user${number}@retro.local`;
    await client.query("INSERT INTO users VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING", [id, email, name, hash, Date.now()]);
    await client.query("INSERT INTO memberships VALUES($1,$2,'member',$3) ON CONFLICT DO NOTHING", [id, board.group_id, Date.now()]);
    const login = await fetch("http://127.0.0.1:3011/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "RetroLocal123!" }) });
    if (!login.ok) throw new Error(`Login failed for ${email}: ${login.status}`);
    const cookie = login.headers.get("set-cookie")?.split(";")[0];
    if (!cookie) throw new Error("Missing session cookie");
    const roomResponse = await fetch("http://127.0.0.1:3011/api/boards/local-demo/realtime", { headers: { Cookie: cookie } });
    if (!roomResponse.ok) throw new Error(`Room read failed: ${roomResponse.status}`);
    const room = await roomResponse.json();
    const result = await fetch("http://127.0.0.1:3011/api/boards/local-demo/commands", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ commandId: randomUUID(), epoch: room.epoch, command: { type: "crew.set", profile: { userId: id, name, avatar: avatars[index % avatars.length], color: colors[index % colors.length] } } })
    });
    if (!result.ok) throw new Error(`Crew update failed for ${email}: ${result.status}`);
  }
  const saved = JSON.parse((await client.query("SELECT state_json FROM board_realtime_state WHERE board_id=$1", [board.id])).rows[0].state_json);
  const count = Object.keys(saved.crew).filter(id => id.startsWith("local-test-user-")).length;
  if (count !== 20) throw new Error(`Expected 20 test crew members, found ${count}`);
  console.log("Added and verified 20 distinct local users in local-demo. Accounts user01@retro.local through user20@retro.local; password RetroLocal123!. These are saved crew members, not live vendor connections.");
} finally { await client.end(); }
