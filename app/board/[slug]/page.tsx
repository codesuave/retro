import { getRoomBootstrap } from "@/lib/realtime-server";
import { redirect } from "next/navigation";
import RetroBoard from "@/components/RetroBoard";
import pool from "@/lib/db";
import { getSessionUser, setActiveGroupForCurrentSession } from "@/lib/auth";
import { getBoardSnapshotBySlug } from "@/lib/board-archive";

export default async function BoardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await getSessionUser();
  if (!user || !user.groups.length) {
    redirect("/?auth=required");
  }

  const { rows } = await pool.query<{ id: string; slug: string; title: string; group_id: string }>(
    "SELECT id, slug, title, group_id FROM boards WHERE slug = $1",
    [slug]
  );
  const board = rows[0];

  if (!board || !user.groups.some((group) => group.id === board.group_id)) {
    redirect("/?missing=1");
  }

  if (user.activeGroup?.id !== board.group_id) {
    await setActiveGroupForCurrentSession(board.group_id);
  }

  const result = await getBoardSnapshotBySlug(slug);
  const snapshot = result?.snapshot ?? null;

  const initialRoom = await getRoomBootstrap(slug, user, false);

  return (
    <RetroBoard
      slug={slug}
      initialRoom={initialRoom}
      boardTitle={board.title}
      initialSnapshot={snapshot}
      sessionUser={user}
    />
  );
}
