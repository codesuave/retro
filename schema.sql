-- Reference schema for Retro Bloom.
-- The app now bootstraps these tables automatically on first database access.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  user_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, group_id)
);

CREATE TABLE IF NOT EXISTS boards (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  group_id TEXT NOT NULL,
  creator_user_id TEXT,
  updated_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  active_group_id TEXT,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS board_admins (
  board_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (board_id, user_id)
);

CREATE TABLE IF NOT EXISTS board_snapshots (
  board_id TEXT PRIMARY KEY,
  board_slug TEXT UNIQUE NOT NULL,
  group_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  note_count INTEGER NOT NULL DEFAULT 0,
  well_count INTEGER NOT NULL DEFAULT 0,
  didnt_count INTEGER NOT NULL DEFAULT 0,
  action_count INTEGER NOT NULL DEFAULT 0,
  open_action_count INTEGER NOT NULL DEFAULT 0,
  completed_action_count INTEGER NOT NULL DEFAULT 0,
  carried_action_count INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token TEXT UNIQUE NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS board_realtime_state (board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE, provider TEXT NOT NULL CHECK (provider IN ('ably','liveblocks')), epoch BIGINT NOT NULL, revision BIGINT NOT NULL, state_json TEXT NOT NULL, updated_at BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS board_realtime_commands (board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, actor_id TEXT NOT NULL, command_id TEXT NOT NULL, payload_hash TEXT NOT NULL, result_revision BIGINT NOT NULL, created_at BIGINT NOT NULL, PRIMARY KEY(board_id,actor_id,command_id));
CREATE TABLE IF NOT EXISTS board_realtime_leases (board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, user_id TEXT NOT NULL, expires_at BIGINT NOT NULL, PRIMARY KEY(board_id,user_id));

CREATE TABLE IF NOT EXISTS board_private_drafts (board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, author_id TEXT NOT NULL, id TEXT NOT NULL, category TEXT NOT NULL CHECK(category IN ('well','didnt','action')), text TEXT NOT NULL, energy TEXT NOT NULL DEFAULT 'mid' CHECK(energy IN ('low','mid','high')), submitted BOOLEAN NOT NULL DEFAULT FALSE, version BIGINT NOT NULL, linked_note_ids TEXT NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL, PRIMARY KEY(board_id,author_id,id));
ALTER TABLE board_private_drafts ADD COLUMN IF NOT EXISTS energy TEXT NOT NULL DEFAULT 'mid' CHECK(energy IN ('low','mid','high'));
ALTER TABLE board_private_drafts ADD COLUMN IF NOT EXISTS submitted BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE board_private_drafts ALTER COLUMN submitted SET DEFAULT FALSE;
ALTER TABLE board_private_drafts ADD COLUMN IF NOT EXISTS deleted_at BIGINT;

CREATE TABLE IF NOT EXISTS board_frozen_drafts (board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, category TEXT NOT NULL CHECK(category IN ('well','didnt','action')), position BIGINT NOT NULL, author_id TEXT NOT NULL, draft_id TEXT NOT NULL, note_json TEXT NOT NULL, revealed BOOLEAN NOT NULL DEFAULT FALSE, PRIMARY KEY(board_id,category,position), UNIQUE(board_id,author_id,draft_id));

CREATE TABLE IF NOT EXISTS board_realtime_outbox (event_id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, provider TEXT NOT NULL, room_id TEXT NOT NULL, epoch BIGINT NOT NULL, revision BIGINT NOT NULL, type TEXT NOT NULL, entity_version BIGINT, reveal_position BIGINT, server_time BIGINT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at BIGINT NOT NULL, delivered_at BIGINT, UNIQUE(board_id,epoch,revision));

CREATE INDEX IF NOT EXISTS idx_realtime_outbox_pending ON board_realtime_outbox(next_attempt_at) WHERE delivered_at IS NULL;
