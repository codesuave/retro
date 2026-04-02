import "server-only";

import { Pool, type PoolClient, type QueryResult, type QueryResultRow, types } from "pg";

// Parse PostgreSQL BIGINT (OID 20) as JS number instead of string.
// Safe for timestamps (ms since epoch fits in JS's 53-bit safe integer range).
types.setTypeParser(20, (val: string) => Number(val));

const rawPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5
});

const bootstrapStatements = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT UNIQUE NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS memberships (
    user_id TEXT NOT NULL,
    group_id TEXT NOT NULL,
    role TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (user_id, group_id)
  )`,
  `CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    group_id TEXT NOT NULL,
    creator_user_id TEXT,
    updated_at BIGINT,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    active_group_id TEXT,
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS board_admins (
    board_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (board_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS board_snapshots (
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
  )`,
  `CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token TEXT UNIQUE NOT NULL,
    expires_at BIGINT NOT NULL,
    used_at BIGINT,
    created_at BIGINT NOT NULL
  )`
] as const;

let schemaReadyPromise: Promise<void> | null = null;

function isMissingRelationError(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "42P01";
}

async function ensureSchema() {
  if (schemaReadyPromise) {
    await schemaReadyPromise;
    return;
  }

  console.info("[db] schema bootstrap starting");
  schemaReadyPromise = (async () => {
    const client = await rawPool.connect();
    try {
      const { rows: contextRows } = await client.query<{
        current_database: string;
        current_schema: string;
        search_path: string;
        current_user: string;
      }>(
        `SELECT
          current_database() AS current_database,
          current_schema() AS current_schema,
          current_setting('search_path') AS search_path,
          current_user AS current_user`
      );
      console.info("[db] connection context", contextRows[0] ?? null);

      for (const statement of bootstrapStatements) {
        await client.query(statement);
      }

      const { rows: verificationRows } = await client.query<{
        users_regclass: string | null;
        public_users_regclass: string | null;
      }>(
        `SELECT
          to_regclass('users')::text AS users_regclass,
          to_regclass('public.users')::text AS public_users_regclass`
      );
      console.info("[db] schema bootstrap verification", verificationRows[0] ?? null);

      console.info("[db] schema bootstrap completed");
    } finally {
      client.release();
    }
  })().catch((error) => {
    console.error("[db] schema bootstrap failed", error);
    schemaReadyPromise = null;
    throw error;
  });

  await schemaReadyPromise;
}

async function query<Row extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<Row>> {
  await ensureSchema();

  try {
    return await rawPool.query<Row>(text, params);
  } catch (error) {
    if (!isMissingRelationError(error)) {
      throw error;
    }

    console.warn("[db] query hit missing relation, retrying schema bootstrap", {
      sql: text.slice(0, 120)
    });

    schemaReadyPromise = null;
    await ensureSchema();
    return rawPool.query<Row>(text, params);
  }
}

async function connect(): Promise<PoolClient> {
  await ensureSchema();
  return rawPool.connect();
}

const pool = {
  connect,
  end: () => rawPool.end(),
  query
};

export { ensureSchema };
export default pool;
