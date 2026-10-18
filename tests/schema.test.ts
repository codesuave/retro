import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { PoolClient } from 'pg';
import pool, { bootstrapSchema } from '../lib/db';

test('existing databases migrate missing private-draft columns without resetting cards', async () => {
  const db = new PGlite();
  // The adapter only adapts the result shape: schema checks, locks and migrations
  // execute real PostgreSQL SQL through the same bootstrap path as production.
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      const result = await db.query(sql, values);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    }
  } as Pick<PoolClient, 'query'>;
  try {
    await db.exec(await readFile('schema.sql', 'utf8'));
    await db.exec(`ALTER TABLE board_private_drafts DROP COLUMN energy;
      ALTER TABLE board_private_drafts DROP COLUMN submitted;
      ALTER TABLE board_private_drafts DROP COLUMN deleted_at;
      INSERT INTO boards(id,slug,title,group_id,creator_user_id,created_at)
        VALUES('existing','existing','Existing board','group','owner',1);
      INSERT INTO board_private_drafts(board_id,author_id,id,category,text,version,linked_note_ids,created_at,updated_at)
        VALUES('existing','alice','legacy','well','A preserved private note',3,'[]',1,2)`);
    const tablesBefore = (await db.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename"
    )).rows;

    await bootstrapSchema(client);

    assert.deepEqual((await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename"
    )).rows, tablesBefore);
    const legacy = (await db.query<{ text: string; version: number; energy: string; submitted: boolean; deleted_at: number | null }>(
      "SELECT text,version,energy,submitted,deleted_at FROM board_private_drafts WHERE id='legacy'"
    )).rows[0];
    assert.equal(legacy.text, 'A preserved private note');
    assert.equal(Number(legacy.version), 3);
    assert.equal(legacy.energy, 'mid');
    assert.equal(legacy.submitted, true);
    assert.equal(legacy.deleted_at, null);

    await db.query(`INSERT INTO board_private_drafts(board_id,author_id,id,category,text,version,linked_note_ids,created_at,updated_at)
      VALUES('existing','bob','new','didnt','An unfinished new draft',1,'[]',3,3)`);
    assert.equal((await db.query<{ submitted: boolean }>(
      "SELECT submitted FROM board_private_drafts WHERE id='new'"
    )).rows[0].submitted, false);
    // The current save SQL can use both migrated columns and a version guard.
    const saved = await db.query<{ energy: string; submitted: boolean }>(
      `UPDATE board_private_drafts SET energy='high',submitted=TRUE,version=version+1
        WHERE id='new' AND version=1 RETURNING energy,submitted`
    );
    assert.deepEqual(saved.rows, [{ energy: 'high', submitted: true }]);
    await db.exec(`ALTER TABLE board_private_drafts ALTER COLUMN submitted SET DEFAULT TRUE;
      UPDATE board_private_drafts SET submitted=FALSE WHERE id='new'`);
    await bootstrapSchema(client);
    assert.equal((await db.query<{ submitted: boolean }>(
      "SELECT submitted FROM board_private_drafts WHERE id='new'"
    )).rows[0].submitted, false, 'correcting an old default must preserve explicit draft privacy');
    const defaults = await db.query<{ column_default: string }>(
      "SELECT column_default FROM information_schema.columns WHERE table_name='board_private_drafts' AND column_name='submitted'"
    );
    assert.equal(defaults.rows[0].column_default, 'false');
    await bootstrapSchema(client); // Idempotent verified-schema path.
  } finally {
    await db.close();
    await pool.end();
  }
});
