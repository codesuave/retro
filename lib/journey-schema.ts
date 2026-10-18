export const journeySchema = [
  `CREATE TABLE IF NOT EXISTS board_private_drafts (board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, author_id TEXT NOT NULL, id TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('well','didnt','action')), text TEXT NOT NULL, energy TEXT NOT NULL DEFAULT 'mid' CHECK(energy IN ('low','mid','high')), submitted BOOLEAN NOT NULL DEFAULT FALSE, version BIGINT NOT NULL, linked_note_ids TEXT NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, PRIMARY KEY(board_id,author_id,id))`,
  `ALTER TABLE board_private_drafts ADD COLUMN IF NOT EXISTS energy TEXT NOT NULL DEFAULT 'mid' CHECK(energy IN ('low','mid','high'))`,
  `ALTER TABLE board_private_drafts ADD COLUMN IF NOT EXISTS submitted BOOLEAN NOT NULL DEFAULT TRUE`,
  `ALTER TABLE board_private_drafts ALTER COLUMN submitted SET DEFAULT FALSE`,
  `ALTER TABLE board_private_drafts ADD COLUMN IF NOT EXISTS deleted_at BIGINT`,
  `CREATE TABLE IF NOT EXISTS board_frozen_drafts (board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, category TEXT NOT NULL CHECK(category IN ('well','didnt','action')), position BIGINT NOT NULL, author_id TEXT NOT NULL, draft_id TEXT NOT NULL, note_json TEXT NOT NULL, revealed BOOLEAN NOT NULL DEFAULT FALSE, PRIMARY KEY(board_id,category,position), UNIQUE(board_id,author_id,draft_id))`,
  `CREATE TABLE IF NOT EXISTS board_realtime_outbox (event_id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, provider TEXT NOT NULL, room_id TEXT NOT NULL, epoch BIGINT NOT NULL, revision BIGINT NOT NULL, type TEXT NOT NULL, entity_version BIGINT, reveal_position BIGINT, server_time BIGINT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at BIGINT NOT NULL, delivered_at BIGINT, UNIQUE(board_id,epoch,revision))`,
  `CREATE INDEX IF NOT EXISTS idx_realtime_outbox_pending ON board_realtime_outbox(next_attempt_at) WHERE delivered_at IS NULL`,
] as const;
