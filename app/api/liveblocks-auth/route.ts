import { Liveblocks } from "@liveblocks/node";
import pool from "@/lib/db";
import { getSessionUser, setActiveGroupForCurrentSession } from "@/lib/auth";

const secret = process.env.LIVEBLOCKS_SECRET_KEY;

const liveblocks = secret ? new Liveblocks({ secret }) : null;

export async function POST(request: Request) {
  if (!liveblocks) {
    console.error("[liveblocks-auth] missing LIVEBLOCKS_SECRET_KEY");
    return Response.json({ error: "Missing LIVEBLOCKS_SECRET_KEY" }, { status: 500 });
  }

  const body = await request.json();
  const room = String(body?.room || "");
  const user = body?.user || {};

  if (!room) {
    console.warn("[liveblocks-auth] missing room");
    return Response.json({ error: "Missing room" }, { status: 400 });
  }

  const sessionUser = await getSessionUser();
  if (!sessionUser || !sessionUser.groups.length) {
    console.warn("[liveblocks-auth] unauthorized", {
      room,
      hasSessionUser: Boolean(sessionUser),
      groupCount: sessionUser?.groups.length ?? 0
    });
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { rows } = await pool.query<{ id: string; group_id: string }>(
    "SELECT id, group_id FROM boards WHERE slug = $1",
    [room]
  );
  const board = rows[0];
  if (!board) {
    console.warn("[liveblocks-auth] board missing", {
      room,
      userId: sessionUser.id,
      activeGroupId: sessionUser.activeGroup?.id ?? null,
      userGroupIds: sessionUser.groups.map((group) => group.id)
    });
    return Response.json({ error: "Board not found" }, { status: 404 });
  }

  const hasBoardAccess = Boolean(board && sessionUser.groups.some((group) => group.id === board.group_id));

  if (!hasBoardAccess) {
    console.warn("[liveblocks-auth] forbidden", {
      room,
      userId: sessionUser.id,
      activeGroupId: sessionUser.activeGroup?.id ?? null,
      userGroupIds: sessionUser.groups.map((group) => group.id),
      boardGroupId: board?.group_id ?? null
    });
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  if (sessionUser.activeGroup?.id !== board.group_id) {
    await setActiveGroupForCurrentSession(board.group_id);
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

  if (status >= 400) {
    console.error("[liveblocks-auth] authorize failed", {
      room,
      userId,
      status,
      responseBody
    });
  }

  return new Response(responseBody, {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}
