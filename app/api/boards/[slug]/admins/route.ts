import { isManagedBoard } from "@/lib/realtime-server";
import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

type UpdateAdminPayload = {
  userId?: string;
  makeAdmin?: boolean;
};

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const user = await getSessionUser();
  const activeGroup = user?.activeGroup;
  if (!user || !activeGroup?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { rows: boardRows } = await pool.query<{ id: string; creator_user_id: string | null }>(
    "SELECT id, creator_user_id FROM boards WHERE slug = $1 AND group_id = $2",
    [slug, activeGroup.id]
  );
  const board = boardRows[0];
  if (!board) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (await isManagedBoard(board.id)) return NextResponse.json({ error: "Managed rooms use commands" }, { status: 409 });

  const canManageAdmins = user.id === board.creator_user_id || activeGroup.role === "admin";
  if (!canManageAdmins) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as UpdateAdminPayload;
  const targetUserId = String(body.userId || "").trim();
  const makeAdmin = Boolean(body.makeAdmin);
  if (!targetUserId) {
    return NextResponse.json({ error: "userId is required." }, { status: 400 });
  }
  if (targetUserId === board.creator_user_id) {
    return NextResponse.json({ error: "Creator is always admin." }, { status: 400 });
  }

  const { rows: memberRows } = await pool.query(
    "SELECT 1 FROM memberships WHERE user_id = $1 AND group_id = $2",
    [targetUserId, activeGroup.id]
  );
  if (!memberRows.length) {
    return NextResponse.json({ error: "User not in this group." }, { status: 400 });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM boards WHERE id=$1 FOR UPDATE", [board.id]);
    if ((await client.query("SELECT 1 FROM board_realtime_state WHERE board_id=$1", [board.id])).rows.length) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Managed rooms use commands" }, { status: 409 });
    }
    if (makeAdmin) {
      await client.query("INSERT INTO board_admins (board_id,user_id,created_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [board.id,targetUserId,Date.now()]);
    } else {
      await client.query("DELETE FROM board_admins WHERE board_id=$1 AND user_id=$2", [board.id,targetUserId]);
    }
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }

  return NextResponse.json({ ok: true });
}
