import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { normalizeSnapshot, type RetroBoardSnapshot } from "@/lib/retro";
import { saveBoardSnapshot } from "@/lib/board-archive";

type SnapshotPayload = {
  snapshot?: Partial<RetroBoardSnapshot>;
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

  const { rows } = await pool.query<{ id: string; slug: string; group_id: string; creator_user_id: string | null }>(
    "SELECT id, slug, group_id, creator_user_id FROM boards WHERE slug = $1",
    [slug]
  );
  const board = rows[0];
  if (!board) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const hasAccess = user.groups.some((group) => group.id === board.group_id);
  if (!hasAccess) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as SnapshotPayload;
  const snapshot = normalizeSnapshot(body.snapshot, board.creator_user_id || user.id);
  const saved = await saveBoardSnapshot({
    boardId: board.id,
    boardSlug: board.slug,
    groupId: board.group_id,
    snapshot
  });

  return NextResponse.json({
    ok: true,
    updatedAt: saved.updatedAt,
    stats: saved.stats
  });
}
