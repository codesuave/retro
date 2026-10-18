import { getSessionUser } from '@/lib/auth';
import { deletePrivateDraft, getPrivateDrafts, savePrivateDraft } from '@/lib/private-drafts';
import { realtimeError } from '@/lib/realtime-server';
import { RoomError } from '@/lib/realtime-model';
type Context = { params: Promise<{ slug: string }> };
export async function GET(_request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  try { return Response.json(await getPrivateDrafts((await context.params).slug, user), { headers: { 'Cache-Control': 'private, no-store' } }); }
  catch (error) { return realtimeError(error); }
}
export async function POST(request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const input = await request.json().catch(() => { throw new RoomError(400, 'Invalid JSON'); });
    return Response.json(await savePrivateDraft((await context.params).slug, user, input), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) { return realtimeError(error); }
}
export async function DELETE(request: Request, context: Context) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const input = await request.json().catch(() => { throw new RoomError(400, 'Invalid JSON'); });
    return Response.json(await deletePrivateDraft((await context.params).slug, user, input), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) { return realtimeError(error); }
}
