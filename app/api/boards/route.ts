import { newJourney } from "@/lib/journey";
import { defaultRoomState } from "@/lib/realtime-model";
import { newRoomProvider, writeRoomProjections } from "@/lib/realtime-server";
import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getSessionUser, setActiveGroupForCurrentSession } from "@/lib/auth";
import { createId } from "@/lib/retro";
import {
  buildInitialBoardSnapshot,
  getBoardArchiveSummaries,
  getLatestCarryOverSource,
  saveBoardSnapshot
} from "@/lib/board-archive";
import type { BoardSummary } from "@/lib/session";

type CreateBoardPayload = {
  slug?: string;
  title?: string;
  carryOpenActions?: boolean;
};

export async function GET(request: Request) {
  const user = await getSessionUser();
  const activeGroup = user?.activeGroup;
  if (!user || !activeGroup?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const slug = searchParams.get("slug");

  if (slug) {
    const { rows } = await pool.query<BoardSummary>(
      `SELECT
        b.id as id,
        b.slug as slug,
        b.title as title,
        b.group_id as group_id,
        b.creator_user_id as creator_user_id,
        COALESCE(s.updated_at, b.updated_at, b.created_at) as updated_at,
        b.created_at as created_at,
        COALESCE(s.note_count, 0) as note_count,
        COALESCE(s.well_count, 0) as well_count,
        COALESCE(s.didnt_count, 0) as didnt_count,
        COALESCE(s.action_count, 0) as action_count,
        COALESCE(s.open_action_count, 0) as open_action_count,
        COALESCE(s.completed_action_count, 0) as completed_action_count,
        COALESCE(s.carried_action_count, 0) as carried_action_count
      FROM boards b
      LEFT JOIN board_snapshots s ON s.board_id = b.id
      WHERE b.slug = $1`,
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
    if (activeGroup.id !== board.group_id) {
      await setActiveGroupForCurrentSession(board.group_id);
    }
    return NextResponse.json({ board });
  }

  const boards = await getBoardArchiveSummaries(activeGroup.id);
  return NextResponse.json({ boards });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  const activeGroup = user?.activeGroup;
  if (!user || !activeGroup?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as CreateBoardPayload;
  const slug = String(body.slug || "").trim();
  const title = String(body.title || "").trim();
  const carryOpenActions = Boolean(body.carryOpenActions);

  if (!slug || !title) {
    return NextResponse.json({ error: "Slug and title are required." }, { status: 400 });
  }
  if (title.length > 60) {
    return NextResponse.json({ error: "Board title must be 60 characters or fewer." }, { status: 400 });
  }

  const { rows: existingRows } = await pool.query<{ id: string }>(
    "SELECT id FROM boards WHERE slug = $1",
    [slug]
  );
  if (existingRows.length) {
    return NextResponse.json({ error: "Board already exists." }, { status: 409 });
  }

  const carryOver = carryOpenActions ? await getLatestCarryOverSource(activeGroup.id) : null;
  const now = Date.now();
  const boardId = createId();

  const provider = newRoomProvider();
  const initialSnapshot = buildInitialBoardSnapshot(user.id, carryOver?.notes ?? []);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "INSERT INTO boards (id, slug, title, group_id, creator_user_id, updated_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [boardId, slug, title, activeGroup.id, user.id, now, now]
    );
    await client.query(
      "INSERT INTO board_admins (board_id, user_id, created_at) VALUES ($1, $2, $3)",
      [boardId, user.id, now]
    );
    if (provider) {
      const state = { ...defaultRoomState(title, user.id, initialSnapshot.notes, initialSnapshot.themeId), journey: newJourney(), settings: initialSnapshot.settings, access: initialSnapshot.access };
      await client.query("INSERT INTO board_realtime_state(board_id,provider,epoch,revision,state_json,updated_at) VALUES($1,$2,1,0,$3,$4)", [boardId,provider,JSON.stringify(state),now]);
      await writeRoomProjections(client, {id:boardId,slug,title,group_id:activeGroup.id,creator_user_id:user.id}, state, now);
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  if (!provider) await saveBoardSnapshot({
    boardId,
    boardSlug: slug,
    groupId: activeGroup.id,
    snapshot: initialSnapshot
  });

  return NextResponse.json({
    board: {
      id: boardId,
      slug,
      title,
      group_id: activeGroup.id,
      creator_user_id: user.id,
      updated_at: now,
      created_at: now,
      note_count: carryOver?.notes.length ?? 0,
      well_count: 0,
      didnt_count: 0,
      action_count: carryOver?.notes.length ?? 0,
      open_action_count: carryOver?.notes.length ?? 0,
      completed_action_count: 0,
      carried_action_count: carryOver?.notes.length ?? 0
    },
    carriedActions: carryOver
      ? {
          count: carryOver.notes.length,
          fromBoardSlug: carryOver.board.slug,
          fromBoardTitle: carryOver.board.title
        }
      : null
  });
}
