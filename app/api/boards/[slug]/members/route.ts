import { getSessionUser } from '@/lib/auth';
import { authorizedBoard, realtimeError } from '@/lib/realtime-server';
import pool from '@/lib/db';
export async function GET(_request: Request, context: { params: Promise<{slug: string}> }) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { board } = await authorizedBoard(client, (await context.params).slug, user);
    const { rows } = await client.query<{id:string; name:string}>('SELECT u.id,u.name FROM users u JOIN memberships m ON m.user_id=u.id WHERE m.group_id=$1 ORDER BY u.name,u.id', [board.group_id]);
    await client.query('COMMIT');
    return Response.json({ members: rows }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) { await client.query('ROLLBACK'); return realtimeError(error); }
  finally { client.release(); }
}
