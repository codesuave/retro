import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { createSession, getUserGroups, verifyPassword } from "@/lib/auth";

type LoginPayload = {
  email?: string;
  password?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as LoginPayload;
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");

  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }

  const { rows } = await pool.query<{ id: string; email: string; name: string; password_hash: string }>(
    "SELECT id, email, name, password_hash FROM users WHERE email = $1",
    [email]
  );
  const user = rows[0];
  if (!user) {
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  const groups = await getUserGroups(user.id);
  const activeGroup = groups[0] ?? null;
  if (!activeGroup) {
    return NextResponse.json({ error: "No team found for this account." }, { status: 403 });
  }

  const session = await createSession(user.id, activeGroup?.id ?? null);
  const response = NextResponse.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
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
