import { isManagedBoard } from "@/lib/realtime-server";
import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

type BoardRow = {
  id: string;
  slug: string;
  title: string;
  group_id: string;
  creator_user_id: string | null;
  updated_at: number | null;
  created_at: number;
};

async function canManageBoard(slug: string, userId: string, groupId: string, groupRole: string) {
  const { rows: boardRows } = await pool.query<BoardRow>(
    "SELECT id, slug, title, group_id, creator_user_id, updated_at, created_at FROM boards WHERE slug = $1 AND group_id = $2",
    [slug, groupId]
  );
  const board = boardRows[0];
  if (!board) return { board: null, allowed: false };

  const { rows: adminRows } = await pool.query(
    "SELECT 1 FROM board_admins WHERE board_id = $1 AND user_id = $2",
    [board.id, userId]
  );

  const allowed =
    groupRole === "admin" || board.creator_user_id === userId || Boolean(adminRows.length);
  return { board, allowed };
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const user = await getSessionUser();
  const activeGroup = user?.activeGroup;
  if (!user || !activeGroup?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { board, allowed } = await canManageBoard(slug, user.id, activeGroup.id, activeGroup.role);
  if (!board) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (await isManagedBoard(board.id)) return NextResponse.json({ error: "Managed rooms use commands" }, { status: 409 });

  const body = (await request.json().catch(() => ({}))) as { title?: string };
  const title = String(body.title || "").trim().slice(0, 60);
  if (!title) {
    return NextResponse.json({ error: "Title is required." }, { status: 400 });
  }

  const now = Date.now();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM boards WHERE id=$1 FOR UPDATE", [board.id]);
    if ((await client.query("SELECT 1 FROM board_realtime_state WHERE board_id=$1", [board.id])).rows.length) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Managed rooms use commands" }, { status: 409 });
    }
    await client.query("UPDATE boards SET title = $1, updated_at = $2 WHERE id = $3", [title, now, board.id]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  return NextResponse.json({
    board: {
      ...board,
      title,
      updated_at: now
    }
  });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const user = await getSessionUser();
  const activeGroup = user?.activeGroup;
  if (!user || !activeGroup?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { board, allowed } = await canManageBoard(slug, user.id, activeGroup.id, activeGroup.role);
  if (!board) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM boards WHERE id=$1 FOR UPDATE", [board.id]);
    await client.query("DELETE FROM board_admins WHERE board_id = $1", [board.id]);
    await client.query("DELETE FROM board_snapshots WHERE board_id = $1", [board.id]);
    await client.query("DELETE FROM boards WHERE id = $1", [board.id]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  return NextResponse.json({ ok: true });
}
