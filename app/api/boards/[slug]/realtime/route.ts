import { getSessionUser } from "@/lib/auth";
import { getRoomBootstrap, realtimeError } from "@/lib/realtime-server";
export async function GET(_request: Request, { params }: {
    params: Promise<{
        slug: string;
    }>;
}) {
    const user = await getSessionUser();
    if (!user)
        return Response.json({ error: "Unauthorized" }, { status: 401 });
    try {
        return Response.json(await getRoomBootstrap((await params).slug, user), { headers: { "Cache-Control": "no-store" } });
    }
    catch (error) {
        return realtimeError(error);
    }
}
