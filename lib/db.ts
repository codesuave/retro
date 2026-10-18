import "server-only";
import { journeySchema } from "./journey-schema";

import { Pool, type PoolClient, type QueryResult, type QueryResultRow, types } from "pg";
import { setTimeout as wait } from "timers/promises";

// Parse PostgreSQL BIGINT (OID 20) as JS number instead of string.
// Safe for timestamps (ms since epoch fits in JS's 53-bit safe integer range).
types.setTypeParser(20, (val: string) => Number(val));

const isLocalDatabase = process.env.RETRO_LOCAL_DATABASE === "true";
const localDatabaseGlobal = globalThis as typeof globalThis & { retroLocalDatabasePool?: Pool };
const existingLocalPool = isLocalDatabase ? localDatabaseGlobal.retroLocalDatabasePool : undefined;
const rawPool = existingLocalPool ?? new Pool({
  connectionString: process.env.DATABASE_URL,
  max: isLocalDatabase ? 1 : 5,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  idle_in_transaction_session_timeout: 30_000,
  lock_timeout: 10_000,
  query_timeout: 30_000,
  statement_timeout: 30_000
});

if (isLocalDatabase) {
  localDatabaseGlobal.retroLocalDatabasePool = rawPool;
}

if (!existingLocalPool) {
  rawPool.on("error", (error, client) => {
    const clientWithPid = client as PoolClient & { processID?: number };
    console.error("[db] pool client error", {
      message: error.message,
      code: "code" in error ? error.code : undefined,
      clientProcessId: clientWithPid.processID ?? null
    });
  });
}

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
  `CREATE TABLE IF NOT EXISTS board_realtime_state (board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE, provider TEXT NOT NULL CHECK (provider IN ('ably','liveblocks')), epoch BIGINT NOT NULL, revision BIGINT NOT NULL, state_json TEXT NOT NULL, updated_at BIGINT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS board_realtime_commands (board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, actor_id TEXT NOT NULL, command_id TEXT NOT NULL, payload_hash TEXT NOT NULL, result_revision BIGINT NOT NULL, created_at BIGINT NOT NULL, PRIMARY KEY(board_id,actor_id,command_id))`,
  `CREATE TABLE IF NOT EXISTS board_realtime_leases (board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, user_id TEXT NOT NULL, expires_at BIGINT NOT NULL, PRIMARY KEY(board_id,user_id))`,
  ...journeySchema,
  `CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token TEXT UNIQUE NOT NULL,
    expires_at BIGINT NOT NULL,
    used_at BIGINT,
    created_at BIGINT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_memberships_user_id ON memberships (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_boards_group_id ON boards (group_id)`,
  `CREATE INDEX IF NOT EXISTS idx_board_snapshots_group_id ON board_snapshots (group_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id)`
] as const;

let schemaReadyPromise: Promise<void> | null = null;
const BOOTSTRAP_LOCK_KEY_1 = 18240319;
const BOOTSTRAP_LOCK_KEY_2 = 9042117;
const BOOTSTRAP_LOCK_WAIT_MS = 15_000;
const BOOTSTRAP_LOCK_POLL_MS = 500;

type SchemaClient = Pick<PoolClient, "query">;

const requiredTables = [
  "users",
  "groups",
  "memberships",
  "boards",
  "sessions",
  "board_admins",
  "board_snapshots",
  "password_reset_tokens",
  "board_realtime_state",
  "board_realtime_commands",
  "board_realtime_leases",
  "board_private_drafts",
  "board_frozen_drafts",
  "board_realtime_outbox"
] as const;

function isSchemaMismatchError(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && (error.code === "42P01" || error.code === "42703");
}

function isTransientConnectionError(
  error: unknown
): error is Error & { code?: string } {
  if (!(error instanceof Error)) {
    return false;
  }

  const code = "code" in error ? String((error as { code?: string }).code ?? "") : "";
  const message = error.message.toLowerCase();

  return (
    code === "57P01" ||
    code === "57P02" ||
    code === "57P03" ||
    code === "ECONNRESET" ||
    code === "EPIPE" ||
    message.includes("connection terminated unexpectedly") ||
    message.includes("terminating connection") ||
    message.includes("connection closed unexpectedly") ||
    message.includes("socket closed")
  );
}

async function getMissingSchema(client: SchemaClient) {
  const { rows } = await client.query<{ table_name: string; regclass: string | null }>(
    `SELECT table_name, to_regclass(table_name)::text AS regclass
      FROM unnest($1::text[]) AS required(table_name)`,
    [Array.from(requiredTables)]
  );

  const missing = rows.filter((row) => row.regclass === null).map((row) => row.table_name);
  // Table existence alone cannot verify additive migrations. Resolve each column
  // against the same search path used by application queries.
  const { rows: columns } = await client.query<{
    column_name: string;
    present: boolean;
    column_default: string | null;
  }>(
    `SELECT required.column_name, attribute.attname IS NOT NULL AS present,
      pg_get_expr(default_value.adbin, default_value.adrelid) AS column_default
      FROM unnest($1::text[]) AS required(column_name)
      LEFT JOIN pg_attribute attribute ON attribute.attrelid = to_regclass('board_private_drafts')
        AND attribute.attname = required.column_name AND NOT attribute.attisdropped
      LEFT JOIN pg_attrdef default_value ON default_value.adrelid = attribute.attrelid
        AND default_value.adnum = attribute.attnum`,
    [["energy", "submitted", "deleted_at"]]
  );
  for (const column of columns) {
    if (!column.present) missing.push(`board_private_drafts.${column.column_name}`);
    else if (column.column_name === "submitted" && column.column_default !== "false") {
      missing.push("board_private_drafts.submitted default false");
    }
  }
  return missing;
}

async function logConnectionContext(client: SchemaClient) {
  const { rows } = await client.query<{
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

  console.info("[db] connection context", rows[0] ?? null);
}

async function verifySchema(client: SchemaClient) {
  const missing = await getMissingSchema(client);
  if (missing.length) throw new Error(`Database schema verification failed: ${missing.join(", ")}`);
  const { rows } = await client.query<{
    users_regclass: string | null;
    public_users_regclass: string | null;
  }>(
    `SELECT
      to_regclass('users')::text AS users_regclass,
      to_regclass('public.users')::text AS public_users_regclass`
  );

  console.info("[db] schema bootstrap verification", rows[0] ?? null);
}

async function waitForSchemaFromAnotherInstance(client: SchemaClient, missingTables: string[]) {
  const deadline = Date.now() + BOOTSTRAP_LOCK_WAIT_MS;
  let currentMissingTables = missingTables;

  console.info("[db] bootstrap advisory lock busy; waiting for schema", {
    missingTables: currentMissingTables,
    timeoutMs: BOOTSTRAP_LOCK_WAIT_MS
  });

  while (Date.now() < deadline) {
    await wait(BOOTSTRAP_LOCK_POLL_MS);
    currentMissingTables = await getMissingSchema(client);

    if (currentMissingTables.length === 0) {
      console.info("[db] schema appeared while waiting for bootstrap lock");
      return true;
    }
  }

  console.error("[db] schema still missing after waiting for bootstrap lock", {
    missingTables: currentMissingTables
  });
  return false;
}

// Used by ensureSchema and migration regression tests with a real PostgreSQL-compatible client.
export async function bootstrapSchema(client: SchemaClient) {
  let hasAdvisoryLock = false;
  try {
    await logConnectionContext(client);

    let missingTables = await getMissingSchema(client);
    if (missingTables.length === 0) {
      console.info("[db] schema bootstrap skipped; all required tables and columns present");
      await verifySchema(client);
      return;
    }

    console.info("[db] schema bootstrap requirements missing", { missingTables });
    console.info("[db] trying bootstrap advisory lock", {
      key1: BOOTSTRAP_LOCK_KEY_1,
      key2: BOOTSTRAP_LOCK_KEY_2
    });

    const { rows: lockRows } = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock($1, $2) AS locked",
      [BOOTSTRAP_LOCK_KEY_1, BOOTSTRAP_LOCK_KEY_2]
    );
    hasAdvisoryLock = Boolean(lockRows[0]?.locked);

    if (!hasAdvisoryLock) {
      const schemaAppeared = await waitForSchemaFromAnotherInstance(client, missingTables);
      if (!schemaAppeared) {
        throw new Error("Database bootstrap lock is busy and required schema is still missing");
      }

      await verifySchema(client);
      return;
    }

    console.info("[db] acquired bootstrap advisory lock");

    missingTables = await getMissingSchema(client);
    if (missingTables.length === 0) {
      console.info("[db] schema bootstrap skipped after lock; all required tables and columns present");
      await verifySchema(client);
      return;
    }

    for (const statement of bootstrapStatements) {
      await client.query(statement);
    }

    await verifySchema(client);

    console.info("[db] schema bootstrap completed");
  } finally {
    if (hasAdvisoryLock) {
      try {
        await client.query("SELECT pg_advisory_unlock($1, $2)", [
          BOOTSTRAP_LOCK_KEY_1,
          BOOTSTRAP_LOCK_KEY_2
        ]);
        console.info("[db] released bootstrap advisory lock");
      } catch (unlockError) {
        console.error("[db] failed to release bootstrap advisory lock", unlockError);
      }
    }
  }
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
      await bootstrapSchema(client);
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
    if (isTransientConnectionError(error)) {
      console.warn("[db] transient query connection error; retrying once", {
        sql: text.slice(0, 120),
        message: error.message
      });
      await wait(150);
      return rawPool.query<Row>(text, params);
    }

    if (!isSchemaMismatchError(error)) {
      throw error;
    }

    console.warn("[db] query hit missing table or column, retrying schema bootstrap", {
      sql: text.slice(0, 120)
    });

    schemaReadyPromise = null;
    await ensureSchema();
    return rawPool.query<Row>(text, params);
  }
}

async function connect(): Promise<PoolClient> {
  await ensureSchema();

  try {
    return await rawPool.connect();
  } catch (error) {
    if (!isTransientConnectionError(error)) {
      throw error;
    }

    console.warn("[db] transient connect error; retrying once", {
      message: error.message
    });
    await wait(150);
    return rawPool.connect();
  }
}

const pool = {
  connect,
  end: () => rawPool.end(),
  query
};

export { ensureSchema };
export default pool;
