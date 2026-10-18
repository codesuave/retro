import { getSessionUser } from "@/lib/auth";
import { parseCommandEnvelope, RoomError } from "@/lib/realtime-model";
import { executeRoomCommand, realtimeError } from "@/lib/realtime-server";
export async function POST(request: Request, { params }: {
    params: Promise<{
        slug: string;
    }>;
}) {
    const user = await getSessionUser();
    if (!user)
        return Response.json({ error: "Unauthorized" }, { status: 401 });
    try {
        const raw = await request.json().catch(() => {
            throw new RoomError(400, "Invalid JSON");
        });
        return Response.json(await executeRoomCommand((await params).slug, user, parseCommandEnvelope(raw)));
    }
    catch (error) {
        return realtimeError(error);
    }
}
