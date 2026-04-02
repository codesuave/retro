import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { hashPassword } from "@/lib/auth";

type Payload = {
  token?: string;
  password?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Payload;
  const token = String(body.token || "").trim().toUpperCase();
  const password = String(body.password || "");

  if (!token || !password) {
    return NextResponse.json({ error: "Token and password are required." }, { status: 400 });
  }
  if (password.length < 6) {
    return NextResponse.json({ error: "Password must be at least 6 characters." }, { status: 400 });
  }

  const { rows } = await pool.query<{ id: string; user_id: string; expires_at: number; used_at: number | null }>(
    "SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token = $1",
    [token]
  );
  const reset = rows[0];
  if (!reset || reset.used_at != null || reset.expires_at < Date.now()) {
    return NextResponse.json({ error: "Invalid or expired reset token." }, { status: 400 });
  }

  const passwordHash = await hashPassword(password);
  const now = Date.now();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, reset.user_id]);
    await client.query("UPDATE password_reset_tokens SET used_at = $1 WHERE id = $2", [now, reset.id]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  return NextResponse.json({ ok: true });
}
