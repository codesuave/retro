import { NextResponse } from "next/server";
import pool from "@/lib/db";
import {
  generateGroupCode,
  getSessionToken,
  getSessionUser,
  setActiveGroupForSession
} from "@/lib/auth";
import { createId } from "@/lib/retro";

type GroupPayload = {
  action?: "create" | "join";
  name?: string;
  code?: string;
};

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ groups: user.groups, activeGroup: user.activeGroup });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  const sessionToken = await getSessionToken();
  if (!user || !sessionToken) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as GroupPayload;
  const action = body.action;

  if (action === "create") {
    const name = String(body.name || "").trim() || `${user.name}'s Team`;
    const now = Date.now();
    let code = generateGroupCode();
    let attempts = 0;
    while (true) {
      const { rows } = await pool.query("SELECT id FROM groups WHERE code = $1", [code]);
      if (!rows.length) break;
      code = generateGroupCode();
      attempts += 1;
      if (attempts > 5) {
        return NextResponse.json({ error: "Could not create group code." }, { status: 500 });
      }
    }
    const groupId = createId();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO groups (id, name, code, created_at) VALUES ($1, $2, $3, $4)",
        [groupId, name, code, now]
      );
      await client.query(
        "INSERT INTO memberships (user_id, group_id, role, created_at) VALUES ($1, $2, $3, $4)",
        [user.id, groupId, "admin", now]
      );
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    await setActiveGroupForSession(sessionToken, user.id, groupId);
    const refreshed = await getSessionUser();
    return NextResponse.json({ user: refreshed });
  }

  if (action === "join") {
    const code = String(body.code || "").trim().toUpperCase();
    if (!code) {
      return NextResponse.json({ error: "Group code is required." }, { status: 400 });
    }
    const { rows } = await pool.query<{ id: string }>(
      "SELECT id FROM groups WHERE code = $1",
      [code]
    );
    const group = rows[0];
    if (!group) {
      return NextResponse.json({ error: "Invalid group code." }, { status: 404 });
    }
    await pool.query(
      "INSERT INTO memberships (user_id, group_id, role, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
      [user.id, group.id, "member", Date.now()]
    );
    await setActiveGroupForSession(sessionToken, user.id, group.id);
    const refreshed = await getSessionUser();
    return NextResponse.json({ user: refreshed });
  }

  return NextResponse.json({ error: "Invalid action." }, { status: 400 });
}
