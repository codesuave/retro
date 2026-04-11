import "server-only";

import { Pool, type PoolClient, type QueryResult, type QueryResultRow, types } from "pg";
import { setTimeout as wait } from "timers/promises";

// Parse PostgreSQL BIGINT (OID 20) as JS number instead of string.
// Safe for timestamps (ms since epoch fits in JS's 53-bit safe integer range).
types.setTypeParser(20, (val: string) => Number(val));

const rawPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  idle_in_transaction_session_timeout: 30_000,
  lock_timeout: 10_000,
  query_timeout: 30_000,
  statement_timeout: 30_000
});

rawPool.on("error", (error, client) => {
  const clientWithPid = client as PoolClient & { processID?: number };
  console.error("[db] pool client error", {
    message: error.message,
    code: "code" in error ? error.code : undefined,
    clientProcessId: clientWithPid.processID ?? null
  });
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

const requiredTables = [
  "users",
  "groups",
  "memberships",
  "boards",
  "sessions",
  "board_admins",
  "board_snapshots",
  "password_reset_tokens"
] as const;

function isMissingRelationError(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && error.code === "42P01";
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

async function getMissingTables(client: PoolClient) {
  const { rows } = await client.query<{ table_name: string; regclass: string | null }>(
    `SELECT table_name, to_regclass(table_name)::text AS regclass
      FROM unnest($1::text[]) AS required(table_name)`,
    [Array.from(requiredTables)]
  );

  return rows.filter((row) => row.regclass === null).map((row) => row.table_name);
}

async function logConnectionContext(client: PoolClient) {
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

async function verifySchema(client: PoolClient) {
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

async function waitForSchemaFromAnotherInstance(client: PoolClient, missingTables: string[]) {
  const deadline = Date.now() + BOOTSTRAP_LOCK_WAIT_MS;
  let currentMissingTables = missingTables;

  console.info("[db] bootstrap advisory lock busy; waiting for schema", {
    missingTables: currentMissingTables,
    timeoutMs: BOOTSTRAP_LOCK_WAIT_MS
  });

  while (Date.now() < deadline) {
    await wait(BOOTSTRAP_LOCK_POLL_MS);
    currentMissingTables = await getMissingTables(client);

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

async function ensureSchema() {
  if (schemaReadyPromise) {
    await schemaReadyPromise;
    return;
  }

  console.info("[db] schema bootstrap starting");
  schemaReadyPromise = (async () => {
    const client = await rawPool.connect();
    let hasAdvisoryLock = false;
    try {
      await logConnectionContext(client);

      let missingTables = await getMissingTables(client);
      if (missingTables.length === 0) {
        console.info("[db] schema bootstrap skipped; all tables present");
        await verifySchema(client);
        return;
      }

      console.info("[db] schema bootstrap tables missing", { missingTables });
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
          throw new Error("Database bootstrap lock is busy and required tables are still missing");
        }

        await verifySchema(client);
        return;
      }

      console.info("[db] acquired bootstrap advisory lock");

      missingTables = await getMissingTables(client);
      if (missingTables.length === 0) {
        console.info("[db] schema bootstrap skipped after lock; all tables present");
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
