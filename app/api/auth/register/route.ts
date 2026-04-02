import { NextResponse } from "next/server";
import pool from "@/lib/db";
import {
  createSession,
  generateGroupCode,
  getUserGroups,
  hashPassword
} from "@/lib/auth";
import { createId } from "@/lib/retro";

type RegisterPayload = {
  name?: string;
  email?: string;
  password?: string;
  groupCode?: string;
  groupName?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as RegisterPayload;
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const groupCode = String(body.groupCode || "").trim().toUpperCase();
  const groupName = String(body.groupName || "").trim();

  if (!name || !email || !password) {
    return NextResponse.json({ error: "Name, email, and password are required." }, { status: 400 });
  }
  if (password.length < 6) {
    return NextResponse.json({ error: "Password must be at least 6 characters." }, { status: 400 });
  }

  const { rows: existingRows } = await pool.query<{ id: string }>(
    "SELECT id FROM users WHERE email = $1",
    [email]
  );
  if (existingRows.length) {
    return NextResponse.json({ error: "Email already registered." }, { status: 409 });
  }

  const now = Date.now();
  const userId = createId();
  const passwordHash = await hashPassword(password);

  let group: { id: string; name: string; code: string };

  if (groupCode) {
    const { rows: groupRows } = await pool.query<{ id: string; name: string; code: string }>(
      "SELECT id, name, code FROM groups WHERE code = $1",
      [groupCode]
    );
    if (!groupRows.length) {
      return NextResponse.json({ error: "Invalid group code." }, { status: 400 });
    }
    group = groupRows[0];
  } else {
    let uniqueCode = generateGroupCode();
    let attempt = 0;
    while (true) {
      const { rows } = await pool.query("SELECT id FROM groups WHERE code = $1", [uniqueCode]);
      if (!rows.length) break;
      uniqueCode = generateGroupCode();
      attempt += 1;
      if (attempt > 5) {
        return NextResponse.json({ error: "Unable to generate group code." }, { status: 500 });
      }
    }
    const newGroupId = createId();
    const newGroupName = groupName || `${name}'s Team`;
    group = { id: newGroupId, name: newGroupName, code: uniqueCode };
  }

  const role = groupCode ? "member" : "admin";

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO users (id, email, name, password_hash, created_at) VALUES ($1, $2, $3, $4, $5)",
      [userId, email, name, passwordHash, now]
    );
    if (!groupCode) {
      await client.query(
        "INSERT INTO groups (id, name, code, created_at) VALUES ($1, $2, $3, $4)",
        [group.id, group.name, group.code, now]
      );
    }
    await client.query(
      "INSERT INTO memberships (user_id, group_id, role, created_at) VALUES ($1, $2, $3, $4)",
      [userId, group.id, role, now]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    const message = error instanceof Error ? error.message : "Registration failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  } finally {
    client.release();
  }

  const session = await createSession(userId, group.id);
  const groups = await getUserGroups(userId);
  const activeGroup = groups.find((g) => g.id === group.id) ?? groups[0] ?? null;
  const response = NextResponse.json({
    user: {
      id: userId,
      name,
      email,
      groups,
      activeGroup
    }
  });
  response.cookies.set("retro_session", session.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(session.expiresAt)
  });
  return response;
}
