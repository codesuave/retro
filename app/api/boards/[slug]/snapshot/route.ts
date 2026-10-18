import { isManagedBoard } from "@/lib/realtime-server";
import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getBoardStats, normalizeSnapshot, type RetroBoardSnapshot } from "@/lib/retro";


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

  if (await isManagedBoard(board.id)) return NextResponse.json({ error: "Managed rooms use commands" }, { status: 409 });

  const body = (await request.json().catch(() => ({}))) as SnapshotPayload;
  const snapshot = normalizeSnapshot(body.snapshot, board.creator_user_id || user.id);
  const client = await pool.connect();
  const now = Date.now();
  const stats = getBoardStats(snapshot.notes);
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM boards WHERE id=$1 FOR UPDATE", [board.id]);
    if ((await client.query("SELECT 1 FROM board_realtime_state WHERE board_id=$1", [board.id])).rows.length) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Managed rooms use commands" }, { status: 409 });
    }
    await client.query(`INSERT INTO board_snapshots(board_id,board_slug,group_id,state_json,note_count,well_count,didnt_count,action_count,open_action_count,completed_action_count,carried_action_count,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)
      ON CONFLICT(board_id) DO UPDATE SET state_json=EXCLUDED.state_json,note_count=EXCLUDED.note_count,well_count=EXCLUDED.well_count,didnt_count=EXCLUDED.didnt_count,action_count=EXCLUDED.action_count,open_action_count=EXCLUDED.open_action_count,completed_action_count=EXCLUDED.completed_action_count,carried_action_count=EXCLUDED.carried_action_count,updated_at=EXCLUDED.updated_at`,
      [board.id,board.slug,board.group_id,JSON.stringify(snapshot),stats.noteCount,stats.wellCount,stats.didntCount,stats.actionCount,stats.openActionCount,stats.completedActionCount,stats.carriedActionCount,now]);
    await client.query("UPDATE boards SET updated_at=$1 WHERE id=$2", [now,board.id]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }

  return NextResponse.json({
    ok: true,
    updatedAt: now,
    stats: stats
  });
}
