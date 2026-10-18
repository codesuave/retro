import { createHash } from "node:crypto";
import { normalizeSnapshot, type RetroBoardSnapshot, type RetroNote } from "./retro";
import { defaultRoomState, normalizeRoomState, type RoomState } from "./realtime-model";

export type RoomExport = {
  format: "retro-room-export-v1";
  exportedAt: string;
  board: { id: string; slug: string; title: string; group_id: string; creator_user_id: string | null };
  databaseSnapshot: { state_json: string; updated_at: number } | null;
  databaseAdmins: string[];
  liveblocks: { roomId: string; room: unknown; storage: Record<string, unknown>; activeUsers: number; sha256: string } | null;
};

export function storageHash(storage: unknown): string {
  return createHash("sha256").update(JSON.stringify(storage)).digest("hex");
}

export function convertRoomExport(bundle: RoomExport): { state: RoomState; warnings: string[]; source: string } {
  if (bundle.format !== "retro-room-export-v1" || !bundle.board?.id || !bundle.board.slug) {
    throw new Error("Not a valid Retro room export.");
  }
  const warnings: string[] = [];
  let archive: RetroBoardSnapshot | null = null;
  if (bundle.databaseSnapshot) {
    archive = normalizeSnapshot(JSON.parse(bundle.databaseSnapshot.state_json));
  }
  const root = bundle.liveblocks?.storage;
  if (root && storageHash(root) !== bundle.liveblocks?.sha256) {
    throw new Error("Liveblocks export checksum does not match.");
  }
  if (root && !Array.isArray(root.notes)) {
    throw new Error("Liveblocks room has no valid notes list. Refusing an empty-board import.");
  }
  if (!root && !archive) throw new Error("Neither Liveblocks storage nor a database archive exists.");
  const notes = (root ? root.notes : archive!.notes) as unknown[];
  const normalizedNotes = notes.map((entry) => {
    if (!entry || typeof entry !== "object") throw new Error("Malformed note in source export.");
    const note = entry as Record<string, unknown>;
    if (typeof note.id !== "string" || !note.id || !["well", "didnt", "action"].includes(String(note.category)) || typeof note.text !== "string") {
      throw new Error("Note is missing its ID, category or text. Refusing a lossy import.");
    }
    return { ...note, ...(!Array.isArray(note.voters) && note.votes && typeof note.votes === "object" ? { voters: Object.keys(note.votes) } : {}) } as RetroNote;
  });
  if (new Set(normalizedNotes.map((note) => note.id)).size !== normalizedNotes.length) throw new Error("Source has duplicate note IDs.");
  const authorId = bundle.board.creator_user_id;
  if (!authorId) throw new Error("Board has no database creator. Resolve ownership before import.");
  const state = defaultRoomState(bundle.board.title, authorId, normalizedNotes, archive?.themeId);
  state.access.admins = [...new Set(bundle.databaseAdmins.filter((id) => id !== authorId))];
  if (root) {
    const title = root.title as { value?: unknown } | undefined;
    const theme = root.theme as { id?: unknown } | undefined;
    const access = root.access as { authorId?: unknown; admins?: unknown; coAuthors?: unknown } | undefined;
    if (typeof title?.value === "string" && title.value.trim()) state.title = title.value;
    if (typeof theme?.id === "string") state.themeId = theme.id;
    if (root.settings) state.settings = root.settings as RoomState["settings"];
    if (root.crew) {
      if (typeof root.crew !== "object" || Array.isArray(root.crew)) throw new Error("Malformed crew list.");
      state.crew = Object.fromEntries(Object.entries(root.crew).map(([userId, member]) => {
        if (!member || typeof member !== "object") throw new Error("Malformed crew profile.");
        return [userId, { ...member, userId }];
      })) as RoomState["crew"];
    }
    if (root.timer) state.timer = { ...(root.timer as RoomState["timer"]), ownerId: null, ownerConnectionId: null };
    const oldAdmins = Array.isArray(access?.admins) ? access.admins : Array.isArray(access?.coAuthors) ? access.coAuthors : [];
    if (access?.authorId !== authorId || JSON.stringify([...oldAdmins].sort()) !== JSON.stringify([...state.access.admins].sort())) {
      warnings.push("Room access differs from database ownership/admins. Database permissions will be authoritative; both sources remain in the raw export.");
    }
    if (archive && JSON.stringify(archive.notes) !== JSON.stringify(normalizedNotes)) {
      warnings.push("Liveblocks notes differ from the database archive. Liveblocks is the selected source; stale archive notes are not merged.");
    }
  } else {
    state.settings = archive!.settings;
    warnings.push("No Liveblocks room exists. Using the database snapshot; it has no persistent crew or timer.");
  }
  if (bundle.liveblocks?.activeUsers) warnings.push("Room had active users when exported. Drain it and export again before applying.");
  return { state: normalizeRoomState(state), warnings, source: root ? "liveblocks" : "database" };
}
