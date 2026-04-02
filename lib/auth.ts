import "server-only";

import crypto from "crypto";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import pool from "./db";
import type { SessionGroup, SessionUser } from "./session";

const SESSION_COOKIE = "retro_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

function generateToken() {
  return crypto.randomBytes(24).toString("hex");
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export async function getSessionToken() {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE)?.value ?? null;
}

export async function createSession(userId: string, activeGroupId: string | null) {
  const token = generateToken();
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  await pool.query(
    "INSERT INTO sessions (id, user_id, active_group_id, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)",
    [token, userId, activeGroupId, expiresAt, now]
  );
  return { token, expiresAt };
}

export async function destroySession(token: string) {
  await pool.query("DELETE FROM sessions WHERE id = $1", [token]);
}

export async function setSessionCookie(token: string, expiresAt: number) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt)
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(0)
  });
}

export async function getUserGroups(userId: string): Promise<SessionGroup[]> {
  const { rows } = await pool.query<SessionGroup>(
    `SELECT g.id as id, g.name as name, g.code as code, m.role as role
     FROM memberships m
     JOIN groups g ON g.id = m.group_id
     WHERE m.user_id = $1
     ORDER BY m.created_at ASC`,
    [userId]
  );
  return rows;
}

export async function setActiveGroupForSession(token: string, userId: string, groupId: string) {
  const { rows } = await pool.query(
    "SELECT 1 FROM memberships WHERE user_id = $1 AND group_id = $2",
    [userId, groupId]
  );
  if (!rows.length) return false;
  await pool.query("UPDATE sessions SET active_group_id = $1 WHERE id = $2", [groupId, token]);
  return true;
}

export async function setActiveGroupForCurrentSession(groupId: string) {
  const token = await getSessionToken();
  if (!token) return false;
  const { rows } = await pool.query<{ id: string; user_id: string }>(
    "SELECT id, user_id FROM sessions WHERE id = $1",
    [token]
  );
  const session = rows[0];
  if (!session) return false;
  return setActiveGroupForSession(token, session.user_id, groupId);
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = await getSessionToken();
  if (!token) return null;

  const { rows: sessionRows } = await pool.query<{
    id: string;
    user_id: string;
    active_group_id: string | null;
    expires_at: number;
  }>(
    "SELECT id, user_id, active_group_id, expires_at FROM sessions WHERE id = $1",
    [token]
  );
  const session = sessionRows[0];
  if (!session) return null;
  if (session.expires_at < Date.now()) {
    await destroySession(session.id);
    return null;
  }

  const { rows: userRows } = await pool.query<{ id: string; email: string; name: string }>(
    "SELECT id, email, name FROM users WHERE id = $1",
    [session.user_id]
  );
  const user = userRows[0];
  if (!user) return null;

  const groups = await getUserGroups(user.id);
  if (!groups.length) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      groups: [],
      activeGroup: null
    };
  }

  const activeGroup =
    groups.find((group) => group.id === session.active_group_id) ??
    groups[0] ??
    null;

  if (activeGroup && activeGroup.id !== session.active_group_id) {
    await pool.query("UPDATE sessions SET active_group_id = $1 WHERE id = $2", [activeGroup.id, session.id]);
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    groups,
    activeGroup
  };
}

export function generateGroupCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}
