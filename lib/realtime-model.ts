import { applyGameCommand, closeSideMission, normalizeSideMission, writingStage, type SideMission, type GameCommand } from "./side-mission";
import { RUNNER_MAX_TICKS } from "./runner";
import { applyJourneyCommand, normalizeJourney, parseJourneyCommand, requireFacilitator } from "./journey-model";
import type { Journey, JourneyCommand } from "./journey";
import { retroThemes, stickerOptions, type ActionStatus, type RetroBoardSnapshot, type RetroNote, type RetroTimer } from "./retro";
export type RoomProviderName = "ably" | "liveblocks";
export type CrewMember = {
    userId: string;
    name: string;
    avatar: string;
    color: string;
};
export type RoomState = {
    journey?: Journey;
    sideMission?: SideMission;
    notes: RetroNote[];
    title: string;
    themeId: string;
    settings: {
        sortByVotes: boolean;
    };
    access: {
        authorId: string;
        admins: string[];
    };
    crew: Record<string, CrewMember>;
    timer: RetroTimer;
};
export type RoomBootstrap = {
    canFacilitate?: boolean;
    mode: "legacy" | "managed";
    provider: RoomProviderName;
    epoch: number;
    revision: number;
    state: RoomState;
    serverTime: number;
    roomId: string;
    channel: string;
    maxParticipants: number;
};
export type RoomCommand = JourneyCommand | GameCommand | {
    type: "note.add";
    note: RetroNote;
} | {
    type: "note.text";
    noteId: string;
    text: string;
    expectedText: string;
} | {
    type: "note.vote";
    noteId: string;
    enabled: boolean;
} | {
    type: "note.reaction";
    noteId: string;
    sticker: string;
    enabled: boolean;
} | {
    type: "note.action";
    noteId: string;
    details: {
        ownerId?: string;
        ownerName?: string;
        ownerAvatar?: string;
        ownerColor?: string;
        actionStatus?: ActionStatus;
    };
} | {
    type: "title.set";
    value: string;
} | {
    type: "theme.set";
    themeId: string;
} | {
    type: "sort.set";
    enabled: boolean;
} | {
    type: "timer.start" | "timer.pause" | "timer.reset";
} | {
    type: "timer.duration";
    minutes: number;
} | {
    type: "timer.music";
    enabled: boolean;
} | {
    type: "crew.set";
    profile: CrewMember;
} | {
    type: "admin.set";
    userId: string;
    enabled: boolean;
};
export type RoomActor = {
    id: string;
    name: string;
    avatar?: string;
    color?: string;
    groupRole?: string;
};
export class RoomError extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}
function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new RoomError(400, "Expected an object");
    return value as Record<string, unknown>;
}
function string(value: unknown, max = 300, empty = false): string {
    if (typeof value !== "string" || value.length > max || (!empty && !value.trim()))
        throw new RoomError(400, "Invalid string");
    return value;
}
function boolean(value: unknown): boolean {
    if (typeof value !== "boolean")
        throw new RoomError(400, "Invalid boolean");
    return value;
}
function number(value: unknown): number {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
        throw new RoomError(400, "Invalid number");
    return value;
}
function strings(value: unknown): string[] {
    if (!Array.isArray(value))
        throw new RoomError(400, "Invalid string list");
    return Array.from(new Set(value.map(v => string(v))));
}
function profile(value: unknown): CrewMember {
    const v = object(value);
    return { userId: string(v.userId), name: string(v.name, 30), avatar: string(v.avatar, 100, true), color: string(v.color, 100, true) };
}
function note(value: unknown): RetroNote {
    const v = object(value);
    const n = { ...v } as unknown as RetroNote;
    string(v.id);
    string(v.text, 4000);
    string(v.authorId, 300, true);
    string(v.author, 30);
    string(v.avatar, 100, true);
    string(v.color, 100, true);
    number(v.createdAt);
    if (!["well", "didnt", "action"].includes(String(v.category)) || !["low", "mid", "high"].includes(String(v.energy)))
        throw new RoomError(400, "Invalid note");
    n.voters = v.voters === undefined ? (v.votes ? Object.keys(object(v.votes)) : []) : strings(v.voters);
    if (v.votes !== undefined)
        for (const vote of Object.values(object(v.votes)))
            string(vote, 300, true);
    n.reactions = {};
    if (v.reactions !== undefined)
        for (const [key, ids] of Object.entries(object(v.reactions))) {
            string(key, 100);
            n.reactions[key] = strings(ids);
        }
    for (const key of ["sticker", "ownerId", "ownerName", "ownerAvatar", "ownerColor", "carriedFromBoardSlug", "carriedFromBoardTitle"])
        if (v[key] !== undefined)
            string(v[key], 300, true);
    for (const key of ["editedAt", "completedAt", "carriedAt"])
        if (v[key] !== undefined)
            number(v[key]);
    if (v.completed !== undefined)
        boolean(v.completed);
    if (v.actionStatus !== undefined && !["open", "in_progress", "done"].includes(String(v.actionStatus)))
        throw new RoomError(400, "Invalid action status");
    return n;
}
export function defaultRoomState(title: string, authorId: string, notes: RetroNote[] = [], themeId = "garden"): RoomState {
    return { title, notes, themeId, settings: { sortByVotes: false }, access: { authorId, admins: [] }, crew: {}, timer: { running: false, remainingMs: 600000, durationMs: 600000, lastTickAt: null, musicOn: false, ownerId: null, ownerConnectionId: null } };
}
export function normalizeRoomState(value: unknown): RoomState {
    const v = object(value), access = object(v.access), settings = object(v.settings), timer = object(v.timer);
    if (!Array.isArray(v.notes))
        throw new RoomError(400, "Invalid notes");
    const crew: Record<string, CrewMember> = {};
    for (const [id, p] of Object.entries(object(v.crew))) {
        crew[id] = profile(p);
        if (crew[id].userId !== id)
            throw new RoomError(400, "Crew identity mismatch");
    }
    return { ...(v.sideMission !== undefined ? { sideMission: normalizeSideMission(v.sideMission) } : {}), ...(v.journey !== undefined ? { journey: normalizeJourney(v.journey) } : {}), notes: v.notes.map(note), title: string(v.title, 60), themeId: string(v.themeId, 100), settings: { sortByVotes: boolean(settings.sortByVotes) }, access: { authorId: string(access.authorId), admins: strings(access.admins) }, crew, timer: { running: boolean(timer.running), remainingMs: number(timer.remainingMs), durationMs: number(timer.durationMs), lastTickAt: timer.lastTickAt === null ? null : number(timer.lastTickAt), musicOn: boolean(timer.musicOn), ownerId: null, ownerConnectionId: null } };
}
export function roomSnapshot(state: RoomState): RetroBoardSnapshot {
    return { notes: state.notes, themeId: state.themeId, settings: state.settings, access: state.access };
}
export function projectRoomState(state: RoomState, now: number): RoomState {
    if (!state.timer.running)
        return state;
    const remainingMs = Math.max(0, state.timer.remainingMs - Math.max(0, now - (state.timer.lastTickAt ?? now)));
    return { ...state, timer: { ...state.timer, remainingMs, running: remainingMs > 0, lastTickAt: remainingMs > 0 ? now : null, ownerId: null, ownerConnectionId: null } };
}
export function parseRoomCommand(raw: unknown): RoomCommand {
    const v = object(raw), type = string(v.type, 100);
    const id = () => string(v.noteId);
    const enabled = () => boolean(v.enabled);
    if (type.startsWith("journey.") || type.startsWith("commitment.")) return parseJourneyCommand(v);
    switch (type) {
        case "game.start": return { type, runId: string(v.runId, 100) };
        case "game.reopen": return { type };
        case "game.finish": {
            const ticks = number(v.ticks);
            if (!Number.isSafeInteger(ticks) || ticks > RUNNER_MAX_TICKS || !Array.isArray(v.jumps) || v.jumps.length > RUNNER_MAX_TICKS) throw new RoomError(400, "Invalid run replay");
            let previous = 0;
            const jumps = v.jumps.map(value => { const tick = number(value); if (!Number.isSafeInteger(tick) || tick <= previous || tick > ticks) throw new RoomError(400, "Invalid jump sequence"); previous = tick; return tick; });
            return { type, runId: string(v.runId, 100), ticks, jumps };
        }
        case "note.add": return { type, note: note(v.note) };
        case "note.text": return { type, noteId: id(), text: string(v.text, 4000), expectedText: string(v.expectedText, 4000, true) };
        case "note.vote": return { type, noteId: id(), enabled: enabled() };
        case "note.reaction": {
            const sticker = string(v.sticker, 100);
            if (!stickerOptions.includes(sticker))
                throw new RoomError(400, "Invalid reaction");
            return { type, noteId: id(), sticker, enabled: enabled() };
        }
        case "note.action": {
            const d = object(v.details), details: Extract<RoomCommand, {
                type: "note.action";
            }>["details"] = {};
            for (const key of ["ownerId", "ownerName", "ownerAvatar", "ownerColor"] as const)
                if (d[key] !== undefined)
                    details[key] = string(d[key], key === "ownerName" ? 30 : 100, true);
            if (d.actionStatus !== undefined) {
                if (!["open", "in_progress", "done"].includes(String(d.actionStatus)))
                    throw new RoomError(400, "Invalid action status");
                details.actionStatus = d.actionStatus as ActionStatus;
            }
            return { type, noteId: id(), details };
        }
        case "title.set": return { type, value: string(v.value, 60).trim() };
        case "theme.set": {
            const themeId = string(v.themeId, 100);
            if (!retroThemes.some(t => t.id === themeId))
                throw new RoomError(400, "Invalid theme");
            return { type, themeId };
        }
        case "sort.set":
        case "timer.music": return { type, enabled: enabled() };
        case "timer.duration": {
            const minutes = number(v.minutes);
            if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120)
                throw new RoomError(400, "Timer duration must be 1 to 120 minutes");
            return { type, minutes };
        }
        case "timer.start":
        case "timer.pause":
        case "timer.reset": return { type };
        case "crew.set": return { type, profile: profile(v.profile) };
        case "admin.set": return { type, userId: string(v.userId), enabled: enabled() };
        default: throw new RoomError(400, "Unknown command");
    }
}
export function parseCommandEnvelope(raw: unknown) {
    const v = object(raw);
    const commandId = string(v.commandId, 100);
    const epoch = number(v.epoch);
    if (!Number.isSafeInteger(epoch))
        throw new RoomError(400, "Invalid epoch");
    return { commandId, epoch, command: parseRoomCommand(v.command) };
}
export function applyRoomCommand(input: RoomState, command: RoomCommand, actor: RoomActor, now: number): RoomState {
    const state = projectRoomState(input, now);
    if (command.type === "game.start" || command.type === "game.finish" || command.type === "game.reopen") return applyGameCommand(state, command, actor, now);
    if (command.type.startsWith("journey.") || command.type.startsWith("commitment.")) {
        const next = applyJourneyCommand(state, command as JourneyCommand, actor, now);
        return !writingStage(next) || (state.journey && !writingStage(state)) || command.type === "journey.reveal" ? closeSideMission(next, now) : next;
    }
    if (state.journey) {
        if (command.type === "note.add" && command.note.category !== "action") throw new RoomError(409, "Use private drafts for reflection cards");
        if (command.type === "note.text" && state.notes.find(n => n.id === command.noteId)?.commitment) throw new RoomError(409, "Use commitment editing for action proposals");
        if (command.type.startsWith("timer.")) requireFacilitator(state, actor);
    }
    const manager = actor.groupRole === "admin" || state.access.authorId === actor.id || state.access.admins.includes(actor.id);
    const manage = () => {
        if (!manager)
            throw new RoomError(403, "Board admin required");
    };
    const updateNote = (fn: (n: RetroNote) => RetroNote) => {
        const found = state.notes.find(n => n.id === ("noteId" in command ? command.noteId : ""));
        if (!found)
            throw new RoomError(404, "Note not found");
        return { ...state, notes: state.notes.map(n => n.id === found.id ? fn(n) : n) };
    };
    switch (command.type) {
        case "note.add": {
            if (state.notes.some(n => n.id === command.note.id))
                throw new RoomError(409, "Note ID already exists");
            const { id, category, text, energy, sticker } = command.note;
            return { ...state, notes: [...state.notes, { id, category, text, energy, sticker, authorId: actor.id, author: state.crew[actor.id]?.name ?? actor.name.slice(0, 30), avatar: state.crew[actor.id]?.avatar ?? actor.avatar ?? "\uD83C\uDF3F", color: state.crew[actor.id]?.color ?? actor.color ?? "#FCA54C", createdAt: now, voters: [], reactions: {}, ...(category === "action" ? { actionStatus: "open" as const, completed: false, ownerId: actor.id, ownerName: state.crew[actor.id]?.name ?? actor.name.slice(0, 30), ownerAvatar: state.crew[actor.id]?.avatar ?? actor.avatar ?? "\uD83C\uDF3F", ownerColor: state.crew[actor.id]?.color ?? actor.color ?? "#FCA54C" } : {}) }] };
        }
        case "note.text": return updateNote(n => {
            if (n.text !== command.expectedText)
                throw new RoomError(409, "Note text changed. Refresh before editing.");
            return n.text === command.text.trim() ? n : { ...n, text: command.text.trim(), editedAt: now };
        });
        case "note.vote": return updateNote(n => ({ ...n, votes: undefined, voters: command.enabled ? Array.from(new Set([...(n.voters ?? []), actor.id])) : (n.voters ?? []).filter(id => id !== actor.id) }));
        case "note.reaction": return updateNote(n => {
            const ids = n.reactions?.[command.sticker] ?? [];
            return { ...n, reactions: { ...n.reactions, [command.sticker]: command.enabled ? Array.from(new Set([...ids, actor.id])) : ids.filter(id => id !== actor.id) } };
        });
        case "note.action": return updateNote(n => {
            if (n.category !== "action")
                throw new RoomError(400, "Action note required");
            const status = command.details.actionStatus ?? n.actionStatus ?? "open";
            return { ...n, ...command.details, actionStatus: status, completed: status === "done", completedAt: status === "done" ? (n.completedAt ?? now) : undefined };
        });
        case "crew.set": return { ...state, ...(state.journey ? { journey: { ...state.journey, ready: { ...state.journey.ready, [actor.id]: state.journey.ready[actor.id] ?? false } } } : {}), crew: { ...state.crew, [actor.id]: { ...command.profile, userId: actor.id, name: command.profile.name.trim().slice(0, 30) } } };
        case "title.set":
            manage();
            return { ...state, title: command.value };
        case "theme.set": return { ...state, themeId: command.themeId };
        case "sort.set": return { ...state, settings: { sortByVotes: command.enabled } };
        case "admin.set":
            if (actor.groupRole !== "admin" && state.access.authorId !== actor.id)
                throw new RoomError(403, "Creator or group admin required");
            if (command.userId === state.access.authorId)
                throw new RoomError(400, "Creator is always admin");
            return { ...state, access: { ...state.access, admins: command.enabled ? Array.from(new Set([...state.access.admins, command.userId])) : state.access.admins.filter(id => id !== command.userId) } };
        case "timer.start": return { ...state, timer: { ...state.timer, running: true, remainingMs: state.timer.remainingMs || state.timer.durationMs, lastTickAt: now } };
        case "timer.pause": return { ...state, timer: { ...state.timer, running: false, lastTickAt: null } };
        case "timer.reset": return { ...state, timer: { ...state.timer, running: false, remainingMs: state.timer.durationMs, lastTickAt: null } };
        case "timer.duration": return { ...state, timer: { ...state.timer, running: false, durationMs: command.minutes * 60000, remainingMs: command.minutes * 60000, lastTickAt: null } };
        case "timer.music": return { ...state, timer: { ...state.timer, musicOn: command.enabled } };
        default: throw new RoomError(400, "Unknown command");
    }
}
