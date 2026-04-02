import { NextResponse } from "next/server";
import {
  getSessionToken,
  getSessionUser,
  setActiveGroupForSession
} from "@/lib/auth";

export async function POST(request: Request) {
  const user = await getSessionUser();
  const token = await getSessionToken();
  if (!user || !token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { groupId?: string };
  const groupId = String(body.groupId || "").trim();
  if (!groupId) {
    return NextResponse.json({ error: "groupId is required." }, { status: 400 });
  }

  const ok = setActiveGroupForSession(token, user.id, groupId);
  if (!ok) {
    return NextResponse.json({ error: "Group is not available for this user." }, { status: 403 });
  }

  const refreshed = await getSessionUser();
  return NextResponse.json({ user: refreshed });
}
