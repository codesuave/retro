import 'server-only';
import { reflectionNoteId } from './private-card-view';
import type { PoolClient } from 'pg';
import pool from './db';
import type { SessionUser } from './session';
import type { DraftInput, PrivateDraft } from './journey';
import { validateLinks, requireVersion, isFacilitator } from './journey-model';
import { normalizeRoomState, RoomError, type RoomState, type RoomBootstrap } from './realtime-model';
import { authorizedBoard, readRealtime, bootstrap, writeRoomProjections, privateActivity } from './realtime-server';
import { enqueueRoomEvent, drainOutbox } from './realtime-outbox';
import type { RetroCategory, RetroNote } from './retro';
type Energy = 'low' | 'mid' | 'high';
type DraftRow = { id: string; author_id: string; category: RetroCategory; text: string; energy: Energy; submitted: boolean; version: number; linked_note_ids: string; created_at: number; updated_at: number; frozen?: boolean; revealed?: boolean; public_note_id?: string | null };
function draft(row: DraftRow): PrivateDraft { return { id: row.id, category: row.category, text: row.text, energy: row.energy, submitted: Boolean(row.submitted), version: Number(row.version), linkedNoteIds: JSON.parse(row.linked_note_ids), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at), frozen: Boolean(row.frozen), revealed: Boolean(row.revealed), ...(row.public_note_id ? { publicNoteId: row.public_note_id } : {}) }; }
export function parseDraftDeletion(raw: unknown): { id: string; expectedVersion: number } {
  const v = raw as { id?: unknown; expectedVersion?: unknown } | null;
  if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !v.id.trim() || v.id.length > 100 || typeof v.expectedVersion !== 'number' || !Number.isSafeInteger(v.expectedVersion) || v.expectedVersion < 0) throw new RoomError(400, 'Invalid draft deletion');
  return { id: v.id, expectedVersion: v.expectedVersion };
}
export function parseDraftInput(raw: unknown): DraftInput {
  const v = raw as DraftInput;
  if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !v.id.trim() || v.id.length > 100 || !['well', 'didnt', 'action'].includes(v.category) || typeof v.text !== 'string' || v.text.length > 4000 || (v.energy !== undefined && !['low', 'mid', 'high'].includes(v.energy)) || (v.submit !== undefined && typeof v.submit !== 'boolean') || !Number.isSafeInteger(v.expectedVersion) || v.expectedVersion < 0) throw new RoomError(400, 'Invalid draft');
  if (v.linkedNoteIds !== undefined && (!Array.isArray(v.linkedNoteIds) || v.linkedNoteIds.length > 200 || v.linkedNoteIds.some(id => typeof id !== 'string' || id.length > 300))) throw new RoomError(400, 'Invalid draft links');
  return { id: v.id, category: v.category, text: v.text, energy: v.energy ?? 'mid', expectedVersion: v.expectedVersion, linkedNoteIds: [...new Set(v.linkedNoteIds ?? [])], submit: v.submit ?? false };
}
async function ownRows(client: PoolClient, boardId: string, authorId: string) {
  return (await client.query<DraftRow>(`SELECT d.*, f.draft_id IS NOT NULL AS frozen, COALESCE(f.revealed,FALSE) AS revealed, f.note_json::jsonb->>'id' AS public_note_id FROM board_private_drafts d LEFT JOIN board_frozen_drafts f ON f.board_id=d.board_id AND f.author_id=d.author_id AND f.draft_id=d.id WHERE d.board_id=$1 AND d.author_id=$2 AND d.deleted_at IS NULL ORDER BY d.created_at,d.id`, [boardId, authorId])).rows;
}
export async function getPrivateDrafts(slug: string, user: SessionUser) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { board } = await authorizedBoard(client, slug, user);
    const drafts = (await ownRows(client, board.id, user.id)).map(draft);
    await client.query('COMMIT');
    return { drafts };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
export async function savePrivateDraft(slug: string, user: SessionUser, raw: unknown) {
  const input = parseDraftInput(raw);
  const client = await pool.connect();
  let room!: RoomBootstrap;
  let saved!: PrivateDraft;
  let boardId = '';
  try {
    await client.query('BEGIN');
    const { board, groupRole } = await authorizedBoard(client, slug, user);
    boardId = board.id;
    const row = await readRealtime(client, board);
    if (!row) throw new RoomError(409, 'Private drafts require a managed journey');
    const state = normalizeRoomState(JSON.parse(row.state_json));
    if (!state.journey) throw new RoomError(409, 'Start a journey first');
    validateLinks(state, input.linkedNoteIds ?? []);
    if (input.category !== 'action' && input.linkedNoteIds?.length) throw new RoomError(400, 'Only action proposals can link reflection cards');
    const deleted = await client.query('SELECT 1 FROM board_private_drafts WHERE board_id=$1 AND author_id=$2 AND id=$3 AND deleted_at IS NOT NULL', [board.id, user.id, input.id]);
    if (deleted.rows.length) throw new RoomError(409, 'This card was deleted. Add a new card instead.');
    const old = (await ownRows(client, board.id, user.id)).find(d => d.id === input.id);
    requireVersion(old ? Number(old.version) : 0, input.expectedVersion);
    if (old && old.category !== input.category) throw new RoomError(400, 'Draft category cannot change');
    if (old?.revealed) throw new RoomError(409, 'This reflection has already been revealed. Add a new private reflection to share another thought.');
    const now = Date.now();
    await client.query(`INSERT INTO board_private_drafts(board_id,author_id,id,category,text,energy,submitted,version,linked_note_ids,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(board_id,author_id,id) DO UPDATE SET text=EXCLUDED.text,energy=EXCLUDED.energy,submitted=board_private_drafts.submitted OR EXCLUDED.submitted,version=EXCLUDED.version,linked_note_ids=EXCLUDED.linked_note_ids,updated_at=EXCLUDED.updated_at`, [board.id, user.id, input.id, input.category, input.text, input.energy ?? 'mid', input.submit ?? false, input.expectedVersion + 1, JSON.stringify(input.linkedNoteIds ?? []), old?.created_at ?? now, now]);
    let next = state;
    const autoReveal = input.submit === true && input.text.trim().length > 0 && input.category !== 'action' && state.journey.revealEnabled[input.category];
    if (autoReveal && input.category !== 'action') next = await revealSection(client, board.id, next, input.category, { onlyDraft: { authorId: user.id, id: input.id } });
    const activity = await privateActivity(client, board.id);
    next = { ...next, journey: { ...next.journey!, ready: { ...next.journey!.ready, [user.id]: false }, activity } };
    if (JSON.stringify(state) !== JSON.stringify(next)) {
      row.revision = Number(row.revision) + 1;
      await client.query('UPDATE board_realtime_state SET state_json=$1,revision=$2,updated_at=$3 WHERE board_id=$4', [JSON.stringify(next), row.revision, now, board.id]);
      await writeRoomProjections(client, board, next, now);
      await enqueueRoomEvent(client, board.id, bootstrap(board, row, next, now), autoReveal ? 'journey.reveal' : 'journey.activity', next.journey!.version, autoReveal && input.category !== 'action' ? next.journey!.queues[input.category]?.revealed : undefined);
    }
    room = { ...bootstrap(board, row, next, now), canFacilitate: isFacilitator(next, { id: user.id, name: user.name, groupRole }) };
    saved = draft((await ownRows(client, board.id, user.id)).find(d => d.id === input.id)!);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
  await drainOutbox({ boardId }).catch(() => undefined);
  return { draft: saved, room };
}
export async function deletePrivateDraft(slug: string, user: SessionUser, raw: unknown) {
  const input = parseDraftDeletion(raw);
  const client = await pool.connect();
  let room!: RoomBootstrap;
  let boardId = '';
  try {
    await client.query('BEGIN');
    const { board, groupRole } = await authorizedBoard(client, slug, user);
    boardId = board.id;
    const row = await readRealtime(client, board);
    if (!row) throw new RoomError(409, 'Private drafts require a managed journey');
    const state = normalizeRoomState(JSON.parse(row.state_json));
    if (!state.journey) throw new RoomError(409, 'Start a journey first');
    const frozen = await client.query('SELECT 1 FROM board_frozen_drafts WHERE board_id=$1 AND author_id=$2 AND draft_id=$3', [board.id, user.id, input.id]);
    if (frozen.rows.length) throw new RoomError(409, 'This card has entered the reveal and can no longer be deleted as a private card.');
    const old = (await ownRows(client, board.id, user.id)).find(d => d.id === input.id);
    const now = Date.now();
    let next = state;
    if (old) {
      requireVersion(Number(old.version), input.expectedVersion);
      const removed = await client.query("UPDATE board_private_drafts SET deleted_at=$5,updated_at=$5,version=version+1,text='',linked_note_ids='[]',submitted=FALSE WHERE board_id=$1 AND author_id=$2 AND id=$3 AND version=$4 AND deleted_at IS NULL", [board.id, user.id, input.id, input.expectedVersion, now]);
      if (removed.rowCount !== 1) throw new RoomError(409, 'Version changed. Refresh before retrying.');
      const activity = await privateActivity(client, board.id);
      next = { ...state, journey: { ...state.journey, ready: { ...state.journey.ready, [user.id]: false }, activity } };
      if (JSON.stringify(state) !== JSON.stringify(next)) {
        row.revision = Number(row.revision) + 1;
        await client.query('UPDATE board_realtime_state SET state_json=$1,revision=$2,updated_at=$3 WHERE board_id=$4', [JSON.stringify(next), row.revision, now, board.id]);
        await writeRoomProjections(client, board, next, now);
        await enqueueRoomEvent(client, board.id, bootstrap(board, row, next, now), 'journey.activity');
      }
    }
    room = { ...bootstrap(board, row, next, now), canFacilitate: isFacilitator(next, { id: user.id, name: user.name, groupRole }) };
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
  await drainOutbox({ boardId }).catch(() => undefined);
  return { room };
}
export async function revealSection(client: PoolClient, boardId: string, state: RoomState, category: 'well' | 'didnt', options: { allowEmpty?: boolean; incrementVersion?: boolean; onlyDraft?: { authorId: string; id: string } } = {}): Promise<RoomState> {
  const j = state.journey!;
  const frozen = options.onlyDraft ? [] : (await client.query<{ position: number; note_json: string }>('SELECT position,note_json FROM board_frozen_drafts WHERE board_id=$1 AND category=$2 AND revealed=FALSE ORDER BY position FOR UPDATE', [boardId, category])).rows;
  const rows = (await client.query<DraftRow & { name: string }>(`SELECT d.*,u.name FROM board_private_drafts d JOIN users u ON u.id=d.author_id WHERE d.board_id=$1 AND d.category=$2 AND d.deleted_at IS NULL AND d.submitted=TRUE AND LENGTH(TRIM(d.text))>0 AND NOT EXISTS (SELECT 1 FROM board_frozen_drafts f WHERE f.board_id=d.board_id AND f.author_id=d.author_id AND f.draft_id=d.id) ${options.onlyDraft ? 'AND d.author_id=$3 AND d.id=$4' : ''} ORDER BY d.created_at,d.id,d.author_id`, options.onlyDraft ? [boardId, category, options.onlyDraft.authorId, options.onlyDraft.id] : [boardId, category])).rows;
  if (!frozen.length && !rows.length) {
    if (options.allowEmpty) return state;
    throw new RoomError(409, 'There are no new private notes to reveal.');
  }
  const max = await client.query<{ position: string | null }>('SELECT MAX(position)::text AS position FROM board_frozen_drafts WHERE board_id=$1 AND category=$2', [boardId, category]);
  const start = Number(max.rows[0]?.position ?? 0);
  const notes: RetroNote[] = frozen.map(row => JSON.parse(row.note_json) as RetroNote);
  if (frozen.length) await client.query('UPDATE board_frozen_drafts SET revealed=TRUE WHERE board_id=$1 AND category=$2 AND revealed=FALSE', [boardId, category]);
  for (const [index, row] of rows.entries()) {
    const crew = state.crew[row.author_id];
    const note: RetroNote = { id: reflectionNoteId(row.author_id, row.id), category, text: row.text, authorId: row.author_id, author: crew?.name ?? row.name.slice(0, 30), avatar: crew?.avatar ?? '🚀', color: crew?.color ?? '#A5B4FC', createdAt: Number(row.created_at), energy: row.energy ?? 'mid', voters: [], reactions: {}, version: 1, revealPosition: start + index + 1, linkedNoteIds: [] };
    await client.query('INSERT INTO board_frozen_drafts(board_id,category,position,author_id,draft_id,note_json,revealed) VALUES($1,$2,$3,$4,$5,$6,TRUE)', [boardId, category, start + index + 1, row.author_id, row.id, JSON.stringify(note)]);
    notes.push(note);
  }
  const counts = await client.query<{ total: string; revealed: string }>('SELECT COUNT(*)::text AS total,COUNT(*) FILTER (WHERE revealed)::text AS revealed FROM board_frozen_drafts WHERE board_id=$1 AND category=$2', [boardId, category]);
  const total = Number(counts.rows[0].total);
  const revealed = Number(counts.rows[0].revealed);
  return { ...state, notes: [...state.notes, ...notes], journey: { ...j, version: j.version + (options.incrementVersion === false ? 0 : 1), activity: { ...j.activity, [category]: options.onlyDraft ? Math.max(0, (j.activity[category] ?? 0) - notes.length) : 0 }, queues: { ...j.queues, [category]: { total, revealed } } } };
}
