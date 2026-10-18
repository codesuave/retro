import { drainOutbox } from '@/lib/realtime-outbox';
import { realtimeError } from '@/lib/realtime-server';
export const maxDuration = 10;
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  try { return Response.json(await drainOutbox({ limit: 100 })); }
  catch (error) { return realtimeError(error); }
}
export const POST = GET;
