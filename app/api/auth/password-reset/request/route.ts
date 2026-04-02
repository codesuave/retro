import crypto from "crypto";
import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { createId } from "@/lib/retro";

type Payload = {
  email?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Payload;
  const email = String(body.email || "").trim().toLowerCase();
  if (!email) {
    return NextResponse.json({ error: "Email is required." }, { status: 400 });
  }

  const { rows } = await pool.query<{ id: string }>(
    "SELECT id FROM users WHERE email = $1",
    [email]
  );
  const user = rows[0];
  if (!user) {
    return NextResponse.json({
      ok: true,
      message: "If an account exists, a reset code has been generated."
    });
  }

  const token = crypto.randomBytes(16).toString("hex").toUpperCase();
  const now = Date.now();
  const expiresAt = now + 1000 * 60 * 15;
  await pool.query(
    "INSERT INTO password_reset_tokens (id, user_id, token, expires_at, used_at, created_at) VALUES ($1, $2, $3, $4, NULL, $5)",
    [createId(), user.id, token, expiresAt, now]
  );

  return NextResponse.json({
    ok: true,
    message: "Reset code generated. It expires in 15 minutes.",
    resetToken: token
  });
}
