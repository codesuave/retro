import 'server-only';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import pool from './db';
import type { RoomBootstrap } from './realtime-model';
import type { PublicRoomEventType } from './realtime-events';
export type PublicRoomEvent = { eventId: string; roomId: string; epoch: number; revision: number; type: PublicRoomEventType; entityVersion: number | null; revealPosition: number | null; serverTime: number };
type OutboxRow = { event_id: string; board_id: string; provider: 'ably' | 'liveblocks'; room_id: string; epoch: number; revision: number; type: string; entity_version: number | null; reveal_position: number | null; server_time: number; attempts: number };
export async function enqueueRoomEvent(client: PoolClient, boardId: string, room: RoomBootstrap, type: PublicRoomEventType, entityVersion?: number, revealPosition?: number) {
  await client.query(`INSERT INTO board_realtime_outbox(event_id,board_id,provider,room_id,epoch,revision,type,entity_version,reveal_position,server_time,next_attempt_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) ON CONFLICT(board_id,epoch,revision) DO NOTHING`, [randomUUID(), boardId, room.provider, room.roomId, room.epoch, room.revision, type, entityVersion ?? null, revealPosition ?? null, room.serverTime]);
}
// Native fetch lets the deadline cancel the actual HTTP operation (including response body).
// Provider retries are owned by SQL, never by an SDK inside a serverless request.
export async function publishOutboxEvent(provider: string, event: PublicRoomEvent, signal: AbortSignal) {
  const key = provider === 'ably' ? process.env.ABLY_API_KEY : process.env.LIVEBLOCKS_SECRET_KEY;
  if (!key) throw new Error('Transport unavailable');
  const response = await fetch(provider === 'ably'
    ? `https://rest.ably.io/channels/${encodeURIComponent(event.roomId)}/messages`
    : `https://api.liveblocks.io/v2/rooms/${encodeURIComponent(event.roomId)}/broadcast_event`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: provider === 'ably' ? `Basic ${Buffer.from(key).toString('base64')}` : `Bearer ${key}` },
    body: JSON.stringify(provider === 'ably' ? { id: event.eventId, name: 'board.changed', data: event } : event),
  });
  await response.arrayBuffer();
  if (!response.ok) throw new Error('Transport unavailable');
}
async function query<T extends import('pg').QueryResultRow>(sql: string, values: unknown[]) {
  const client = await pool.connect();
  try { return await client.query<T>(sql, values); }
  finally { client.release(); }
}
export async function drainOutbox(options: { boardId?: string; now?: number; limit?: number; budgetMs?: number; publish?: typeof publishOutboxEvent } = {}) {
  let delivered = 0;
  let failed = 0;
  const started = performance.now();
  const budget = Math.max(1, Math.min(options.budgetMs ?? (options.boardId ? 1200 : 8000), 8000));
  const limit = Math.max(1, Math.min(options.limit ?? (options.boardId ? 1 : 100), 100));
  for (let i = 0; i < limit; i++) {
    if (performance.now() - started >= budget) break;
    const now = options.now ?? Date.now();
    // One atomic, committed reservation. No SQL connection or transaction survives HTTP.
    // A crashed invocation's lease expires, retaining its stable event ID for retry.
    const lease = now + 10000;
    const claimed = await query<OutboxRow>(`UPDATE board_realtime_outbox o SET next_attempt_at=$3,attempts=o.attempts+1
      WHERE o.event_id=(SELECT pending.event_id FROM board_realtime_outbox pending
        JOIN board_realtime_state current ON current.board_id=pending.board_id AND current.epoch=pending.epoch AND current.provider=pending.provider
        WHERE pending.delivered_at IS NULL AND pending.next_attempt_at <= $1 AND ($2::text IS NULL OR pending.board_id=$2)
        ORDER BY pending.next_attempt_at,pending.revision LIMIT 1 FOR UPDATE OF pending SKIP LOCKED)
      RETURNING o.*`, [now, options.boardId ?? null, lease]);
    const row = claimed.rows[0];
    if (!row) break;
    const remaining = budget - (performance.now() - started);
    if (remaining <= 0) {
      await query('UPDATE board_realtime_outbox SET next_attempt_at=$1,attempts=attempts-1 WHERE event_id=$2 AND next_attempt_at=$3', [now, row.event_id, lease]);
      break;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('Publication deadline exceeded')), Math.min(1000, remaining));
    const event: PublicRoomEvent = { eventId: row.event_id, roomId: row.room_id, epoch: Number(row.epoch), revision: Number(row.revision), type: row.type as PublicRoomEventType, entityVersion: row.entity_version === null ? null : Number(row.entity_version), revealPosition: row.reveal_position === null ? null : Number(row.reveal_position), serverTime: Number(row.server_time) };
    let published = false;
    try { await (options.publish ?? publishOutboxEvent)(row.provider, event, controller.signal); published = true; }
    catch { /* Durable retry below; later events retain their own committed progress. */ }
    finally { clearTimeout(timeout); }
    if (published) {
      await query('UPDATE board_realtime_outbox SET delivered_at=$1 WHERE event_id=$2 AND next_attempt_at=$3', [now, row.event_id, lease]);
      delivered++;
    } else {
      await query('UPDATE board_realtime_outbox SET next_attempt_at=$1 WHERE event_id=$2 AND next_attempt_at=$3', [now + Math.min(300000, 1000 * 2 ** Math.min(Number(row.attempts) - 1, 8)), row.event_id, lease]);
      failed++;
    }
  }
  return { delivered, failed };
}
