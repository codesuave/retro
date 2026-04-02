import { Liveblocks } from "@liveblocks/node";
import pool from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

const secret = process.env.LIVEBLOCKS_SECRET_KEY;

const liveblocks = secret ? new Liveblocks({ secret }) : null;

export async function POST(request: Request) {
  if (!liveblocks) {
    return new Response("Missing LIVEBLOCKS_SECRET_KEY", { status: 403 });
  }

  const body = await request.json();
  const room = String(body?.room || "");
  const user = body?.user || {};

  if (!room) {
    return new Response("Missing room", { status: 400 });
  }

  const sessionUser = await getSessionUser();
  if (!sessionUser || !sessionUser.groups.length) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { rows } = await pool.query<{ group_id: string }>(
    "SELECT group_id FROM boards WHERE slug = $1",
    [room]
  );
  const board = rows[0];
  if (!board || !sessionUser.groups.some((group) => group.id === board.group_id)) {
    return new Response("Forbidden", { status: 403 });
  }

  const userId = sessionUser.id;
  const session = liveblocks.prepareSession(userId, {
    userInfo: {
      name:
        typeof user?.name === "string" && user.name
          ? user.name
          : sessionUser.name || "Guest",
      avatar: typeof user?.avatar === "string" ? user.avatar : "",
      color: typeof user?.color === "string" ? user.color : ""
    }
  });

  session.allow(room, session.FULL_ACCESS);

  const { status, body: responseBody } = await session.authorize();

  return new Response(responseBody, {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}
