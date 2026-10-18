import "server-only";

import pool from "./db";
import {
  createId,
  getBoardStats,
  normalizeActionStatus,
  normalizeRetroNote,
  normalizeSnapshot,
  pickRandomThemeId,
  type RetroBoardSnapshot,
  type RetroNote
} from "./retro";
import type { BoardSummary } from "./session";

type BoardRow = {
  id: string;
  slug: string;
  title: string;
  group_id: string;
  creator_user_id: string | null;
  updated_at: number | null;
  created_at: number;
};

type SnapshotRow = {
  board_id: string;
  board_slug: string;
  group_id: string;
  state_json: string;
  note_count: number;
  well_count: number;
  didnt_count: number;
  action_count: number;
  open_action_count: number;
  completed_action_count: number;
  carried_action_count: number;
  updated_at: number;
  created_at: number;
};

function parseSnapshot(row: SnapshotRow | null | undefined, fallbackAuthorId = ""): RetroBoardSnapshot | null {
  if (!row) return null;

  try {
    const parsed = JSON.parse(row.state_json) as Partial<RetroBoardSnapshot>;
    return normalizeSnapshot(parsed, fallbackAuthorId);
  } catch {
    return normalizeSnapshot(null, fallbackAuthorId);
  }
}

function createCarriedActionNote(
  note: RetroNote,
  sourceBoard: Pick<BoardRow, "slug" | "title">
): RetroNote {
  const normalized = normalizeRetroNote(note);
  const now = Date.now();

  return {
    ...normalized,
    id: createId(),
    category: "action",
    actionStatus: "open",
    completed: false,
    completedAt: undefined,
    carriedFromBoardSlug: sourceBoard.slug,
    carriedFromBoardTitle: sourceBoard.title,
    carriedAt: now,
    createdAt: now,
    editedAt: undefined
  };
}

export function buildInitialBoardSnapshot(
  authorId: string,
  carriedNotes: RetroNote[] = []
): RetroBoardSnapshot {
  return normalizeSnapshot(
    {
      notes: carriedNotes.map((note) => normalizeRetroNote(note)),
      themeId: pickRandomThemeId(),
      settings: { sortByVotes: false },
      access: { authorId, admins: [] }
    },
    authorId
  );
}

export async function saveBoardSnapshot(input: {
  boardId: string;
  boardSlug: string;
  groupId: string;
  snapshot: RetroBoardSnapshot;
}) {
  const snapshot = normalizeSnapshot(input.snapshot);
  const stats = getBoardStats(snapshot.notes);
  const now = Date.now();
  const stateJson = JSON.stringify(snapshot);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO board_snapshots (
        board_id,
        board_slug,
        group_id,
        state_json,
        note_count,
        well_count,
        didnt_count,
        action_count,
        open_action_count,
        completed_action_count,
        carried_action_count,
        created_at,
        updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      ON CONFLICT (board_id) DO UPDATE SET
        board_slug = EXCLUDED.board_slug,
        group_id = EXCLUDED.group_id,
        state_json = EXCLUDED.state_json,
        note_count = EXCLUDED.note_count,
        well_count = EXCLUDED.well_count,
        didnt_count = EXCLUDED.didnt_count,
        action_count = EXCLUDED.action_count,
        open_action_count = EXCLUDED.open_action_count,
        completed_action_count = EXCLUDED.completed_action_count,
        carried_action_count = EXCLUDED.carried_action_count,
        updated_at = EXCLUDED.updated_at`,
      [
        input.boardId,
        input.boardSlug,
        input.groupId,
        stateJson,
        stats.noteCount,
        stats.wellCount,
        stats.didntCount,
        stats.actionCount,
        stats.openActionCount,
        stats.completedActionCount,
        stats.carriedActionCount,
        now,
        now
      ]
    );
    await client.query("UPDATE boards SET updated_at = $1 WHERE id = $2", [now, input.boardId]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  return { updatedAt: now, stats };
}

export async function getBoardSnapshotBySlug(slug: string) {
  const { rows } = await pool.query<
    BoardRow & {
      snapshot_board_id: string | null;
      state_json: string | null;
      note_count: number | null;
      well_count: number | null;
      didnt_count: number | null;
      action_count: number | null;
      open_action_count: number | null;
      completed_action_count: number | null;
      carried_action_count: number | null;
      snapshot_updated_at: number | null;
      snapshot_created_at: number | null;
    }
  >(
    `SELECT
      b.id as id,
      b.slug as slug,
      b.title as title,
      b.group_id as group_id,
      b.creator_user_id as creator_user_id,
      b.updated_at as updated_at,
      b.created_at as created_at,
      s.board_id as snapshot_board_id,
      s.state_json as state_json,
      s.note_count as note_count,
      s.well_count as well_count,
      s.didnt_count as didnt_count,
      s.action_count as action_count,
      s.open_action_count as open_action_count,
      s.completed_action_count as completed_action_count,
      s.carried_action_count as carried_action_count,
      s.updated_at as snapshot_updated_at,
      s.created_at as snapshot_created_at
    FROM boards b
    LEFT JOIN board_snapshots s ON s.board_id = b.id
    WHERE b.slug = $1`,
    [slug]
  );
  const row = rows[0];
  if (!row) return null;

  const snapshot = row.snapshot_board_id
    ? parseSnapshot(
        {
          board_id: row.snapshot_board_id,
          board_slug: row.slug,
          group_id: row.group_id,
          state_json: row.state_json || "{}",
          note_count: row.note_count || 0,
          well_count: row.well_count || 0,
          didnt_count: row.didnt_count || 0,
          action_count: row.action_count || 0,
          open_action_count: row.open_action_count || 0,
          completed_action_count: row.completed_action_count || 0,
          carried_action_count: row.carried_action_count || 0,
          updated_at: row.snapshot_updated_at || row.updated_at || row.created_at,
          created_at: row.snapshot_created_at || row.created_at
        },
        row.creator_user_id || ""
      )
    : null;

  return {
    board: {
      id: row.id,
      slug: row.slug,
      title: row.title,
      group_id: row.group_id,
      creator_user_id: row.creator_user_id,
      updated_at: row.updated_at,
      created_at: row.created_at
    },
    snapshot
  };
}

export async function getBoardArchiveSummaries(groupId: string): Promise<BoardSummary[]> {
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
    WHERE b.group_id = $1
    ORDER BY COALESCE(s.updated_at, b.updated_at, b.created_at) DESC, b.created_at DESC`,
    [groupId]
  );
  return rows;
}

export async function getLatestCarryOverSource(groupId: string, excludeSlug?: string) {
  let queryText: string;
  let params: string[];

  if (excludeSlug) {
    queryText = `SELECT
      b.id as id,
      b.slug as slug,
      b.title as title,
      b.group_id as group_id,
      b.creator_user_id as creator_user_id,
      b.updated_at as updated_at,
      b.created_at as created_at,
      s.board_id as snapshot_board_id,
      s.state_json as state_json
    FROM boards b
    JOIN board_snapshots s ON s.board_id = b.id
    WHERE b.group_id = $1
      AND s.open_action_count > 0
      AND b.slug != $2
    ORDER BY COALESCE(s.updated_at, b.updated_at, b.created_at) DESC
    LIMIT 1`;
    params = [groupId, excludeSlug];
  } else {
    queryText = `SELECT
      b.id as id,
      b.slug as slug,
      b.title as title,
      b.group_id as group_id,
      b.creator_user_id as creator_user_id,
      b.updated_at as updated_at,
      b.created_at as created_at,
      s.board_id as snapshot_board_id,
      s.state_json as state_json
    FROM boards b
    JOIN board_snapshots s ON s.board_id = b.id
    WHERE b.group_id = $1
      AND s.open_action_count > 0
    ORDER BY COALESCE(s.updated_at, b.updated_at, b.created_at) DESC
    LIMIT 1`;
    params = [groupId];
  }

  const { rows } = await pool.query<BoardRow & { snapshot_board_id: string; state_json: string }>(
    queryText,
    params
  );
  const row = rows[0];
  if (!row) return null;

  const snapshot = parseSnapshot(
    {
      board_id: row.snapshot_board_id,
      board_slug: row.slug,
      group_id: row.group_id,
      state_json: row.state_json,
      note_count: 0,
      well_count: 0,
      didnt_count: 0,
      action_count: 0,
      open_action_count: 0,
      completed_action_count: 0,
      carried_action_count: 0,
      updated_at: row.updated_at || row.created_at,
      created_at: row.created_at
    },
    row.creator_user_id || ""
  );

  if (!snapshot) return null;

  const notes = snapshot.notes
    .filter((note) => note.category === "action" && (!note.commitment || ["committed", "in_progress"].includes(note.commitment.status)) && normalizeActionStatus(note) !== "done")
    .map((note) => createCarriedActionNote(note, row));

  if (!notes.length) return null;

  return { board: row, notes };
}
