import { Rest } from "ably";
import { getSessionUser } from "@/lib/auth";
import { RoomError } from "@/lib/realtime-model";
import { getRoomBootstrap, realtimeError } from "@/lib/realtime-server";
export async function POST(request: Request) {
    const user = await getSessionUser();
    if (!user)
        return Response.json({ error: "Unauthorized" }, { status: 401 });
    try {
        const raw = await request.json().catch(() => {
            throw new RoomError(400, "Invalid JSON");
        });
        if (!raw || typeof raw.slug !== "string" || !Number.isSafeInteger(raw.epoch))
            throw new RoomError(400, "Slug and epoch required");
        const room = await getRoomBootstrap(raw.slug, user);
        if (room.mode !== "managed" || room.provider !== "ably" || room.epoch !== raw.epoch)
            throw new RoomError(403, "Room provider changed");
        if (!process.env.ABLY_API_KEY)
            throw new RoomError(503, "Ably is not configured");
        const token = await new Rest(process.env.ABLY_API_KEY).auth.createTokenRequest({ clientId: user.id, ttl: 60000, capability: JSON.stringify({ [room.channel]: ["subscribe", "presence"] }) });
        return Response.json(token, { headers: { "Cache-Control": "no-store" } });
    }
    catch (error) {
        return realtimeError(error);
    }
}
