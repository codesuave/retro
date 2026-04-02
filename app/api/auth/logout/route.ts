import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import pool from "@/lib/db";

export async function POST() {
  const cookieStore = await cookies();
  const token = cookieStore.get("retro_session")?.value;
  if (token) {
    await pool.query("DELETE FROM sessions WHERE id = $1", [token]);
  }
  const response = NextResponse.json({ ok: true });
  response.cookies.set("retro_session", "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(0)
  });
  return response;
}
