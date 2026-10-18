"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { LiveList, LiveObject } from "@liveblocks/client";
import { RoomProvider, useMutation, useOthers, useSelf, useStatus, useErrorListener, useStorage, useUpdateMyPresence, type CrewMember } from "./liveblocks";
import { normalizeActionStatus, retroThemes, stickerOptions, type ActionStatus, type RetroNote } from "./retro";
import type { UserProfile } from "./profile";
import type { RoomBootstrap, RoomCommand, RoomState } from "./realtime-model";
import { RoomContext, type RoomView } from "./realtime-room";

const defaultDurationMs = 600000;

export function LegacyRoom({ initial, profile, children }: { initial: RoomBootstrap; profile: UserProfile; children: ReactNode }) {
  const [storage] = useState(() => ({
    notes: new LiveList(initial.state.notes.map(note => new LiveObject(note))),
    timer: new LiveObject(initial.state.timer),
    title: new LiveObject({value: initial.state.title}),
    theme: new LiveObject({id: initial.state.themeId}),
    access: new LiveObject({...initial.state.access, coAuthors: initial.state.access.admins}),
    settings: new LiveObject(initial.state.settings),
    crew: new LiveObject(initial.state.crew)
  }));
  return <RoomProvider id={initial.roomId} initialStorage={storage} initialPresence={{userId:profile.id,name:profile.name,avatar:profile.avatar,color:profile.color}}>
    <LegacyBridge initial={initial} profile={profile}>{children}</LegacyBridge>
  </RoomProvider>;
}

function LegacyBridge({initial, profile, children}: {initial:RoomBootstrap; profile:UserProfile; children:ReactNode}) {
  const root = useStorage(root => root);
  const others = useOthers();
  const self = useSelf();
  const connectionStatus = useStatus();
  const [error, setError] = useState<string|null>(null);
  useErrorListener(cause => setError(cause.message || "Could not connect to this room."));
  const update = useUpdateMyPresence();
  const state = useMemo(():RoomState|null => root ? {
    notes: root.notes.map(note => ({...note})) as RetroNote[],
    timer: {...root.timer}, title:root.title.value, themeId:root.theme.id,
    access:{authorId:root.access.authorId,admins:[...(root.access.admins ?? root.access.coAuthors ?? [])]},
    settings:{sortByVotes:root.settings?.sortByVotes ?? false}, crew:Object.fromEntries(Object.entries(root.crew ?? {}).map(([userId,member])=>[userId,{...member,userId}]))
  } : null, [root]);
  const registerInCrew = useMutation(({ storage }, member: CrewMember & { id: string }) => {
    const crew = storage.get("crew");
    crew.set(member.id, { name: member.name, avatar: member.avatar, color: member.color });
  }, []);

  const updateTitle = useMutation(({ storage }, value: string) => {
    const titleStore = storage.get("title");
    titleStore.set("value", value.slice(0, 60));
  }, []);

  const updateTheme = useMutation(({ storage }, nextThemeId: string) => {
    if (!retroThemes.some((theme) => theme.id === nextThemeId)) return;
    let themeStore = storage.get("theme") as LiveObject<{ id: string }> | null;
    if (!themeStore) {
      themeStore = new LiveObject({ id: nextThemeId });
      storage.set("theme", themeStore);
      return;
    }
    themeStore.set("id", nextThemeId);
  }, []);

  const addNote = useMutation(({ storage }, note: RetroNote) => {
    const list = storage.get("notes");
    list.push(new LiveObject(note));
  }, []);

  const updateNoteText = useMutation(({ storage }, noteId: string, text: string) => {
    const list = storage.get("notes");
    for (let index = 0; index < list.length; index += 1) {
      const note = list.get(index);
      if (!note) continue;
      if (note.get("id") !== noteId) continue;
      note.set("text", text.slice(0, 280));
      note.set("editedAt", Date.now());
      break;
    }
  }, []);

  const toggleVote = useMutation(
    ({ storage }, noteId: string, userId: string, enabled: boolean) => {
      const list = storage.get("notes");
      for (let index = 0; index < list.length; index += 1) {
        const note = list.get(index);
        if (!note) continue;
        if (note.get("id") !== noteId) continue;
        if (note.get("category") === "action") return;
        const voters = note.get("voters") as string[] | undefined;
        const legacyVotes = note.get("votes") as Record<string, string> | undefined;
        const seedVoters = voters ?? (legacyVotes ? Object.keys(legacyVotes) : []);
        const next = enabled
          ? Array.from(new Set([...seedVoters, userId]))
          : seedVoters.filter((id) => id !== userId);
        note.set("voters", next);
        break;
      }
    },
    []
  );

  const toggleReaction = useMutation(
    ({ storage }, noteId: string, userId: string, sticker: string, enabled: boolean) => {
      if (!stickerOptions.includes(sticker)) return;
      const list = storage.get("notes");
      for (let index = 0; index < list.length; index += 1) {
        const note = list.get(index);
        if (!note) continue;
        if (note.get("id") !== noteId) continue;
        if (note.get("category") === "action") return;
        const existing = note.get("reactions") as Record<string, string[]> | undefined;
        const next: Record<string, string[]> = { ...(existing ?? {}) };
        const current = next[sticker] ?? [];
        next[sticker] = enabled
          ? Array.from(new Set([...current, userId]))
          : current.filter((id) => id !== userId);
        note.set("reactions", next);
        break;
      }
    },
    []
  );

  const updateActionDetails = useMutation(
    (
      { storage },
      noteId: string,
      payload: {
        ownerId?: string;
        ownerName?: string;
        ownerAvatar?: string;
        ownerColor?: string;
        actionStatus?: ActionStatus;
      }
    ) => {
      const list = storage.get("notes");
      for (let index = 0; index < list.length; index += 1) {
        const note = list.get(index);
        if (!note) continue;
        if (note.get("id") !== noteId) continue;
        if (note.get("category") !== "action") return;
        if (typeof payload.ownerId === "string") {
          note.set("ownerId", payload.ownerId);
        }
        if (typeof payload.ownerName === "string") {
          note.set("ownerName", payload.ownerName.slice(0, 30));
        }
        if (typeof payload.ownerAvatar === "string") {
          note.set("ownerAvatar", payload.ownerAvatar);
        }
        if (typeof payload.ownerColor === "string") {
          note.set("ownerColor", payload.ownerColor);
        }
        if (payload.actionStatus) {
          note.set("actionStatus", payload.actionStatus);
          note.set("completed", payload.actionStatus === "done");
          note.set("completedAt", payload.actionStatus === "done" ? Date.now() : undefined);
        }
        note.set("editedAt", Date.now());
        break;
      }
    },
    []
  );

  const tickTimer = useMutation(({ storage }) => {
    const timerState = storage.get("timer");
    if (!timerState.get("running")) return;
    const lastTickAt = timerState.get("lastTickAt") || Date.now();
    const now = Date.now();
    const remainingMs =
      (timerState.get("remainingMs") as number | undefined) ??
      (timerState.get("durationMs") as number | undefined) ??
      defaultDurationMs;
    const nextRemaining = Math.max(remainingMs - (now - lastTickAt), 0);
    timerState.set("remainingMs", nextRemaining);
    timerState.set("lastTickAt", now);
    if (nextRemaining === 0) {
      timerState.set("running", false);
      timerState.set("lastTickAt", null);
    }
  }, []);

  const startTimer = useMutation(
    ({ storage }, userId: string, connectionId: number | null) => {
      const timerState = storage.get("timer");
      if (timerState.get("running")) return;
      const remainingMs =
        (timerState.get("remainingMs") as number | undefined) ??
        (timerState.get("durationMs") as number | undefined) ??
        defaultDurationMs;
      const durationMs =
        (timerState.get("durationMs") as number | undefined) ?? defaultDurationMs;
      const nextRemaining = remainingMs > 0 ? remainingMs : durationMs;
      timerState.set("remainingMs", nextRemaining);
      timerState.set("running", true);
      timerState.set("lastTickAt", Date.now());
      timerState.set("ownerId", userId);
      timerState.set("ownerConnectionId", connectionId);
    },
    []
  );

  const stopTimer = useMutation(({ storage }) => {
    const timerState = storage.get("timer");
    if (!timerState.get("running")) return;
    const lastTickAt = timerState.get("lastTickAt") || Date.now();
    const now = Date.now();
    const remainingMs =
      (timerState.get("remainingMs") as number | undefined) ??
      (timerState.get("durationMs") as number | undefined) ??
      defaultDurationMs;
    const nextRemaining = Math.max(remainingMs - (now - lastTickAt), 0);
    timerState.set("remainingMs", nextRemaining);
    timerState.set("running", false);
    timerState.set("lastTickAt", null);
    timerState.set("ownerId", null);
    timerState.set("ownerConnectionId", null);
  }, []);

  const resetTimer = useMutation(({ storage }) => {
    const timerState = storage.get("timer");
    const durationMs =
      (timerState.get("durationMs") as number | undefined) ?? defaultDurationMs;
    timerState.set("remainingMs", durationMs);
    timerState.set("running", false);
    timerState.set("lastTickAt", null);
    timerState.set("ownerId", null);
    timerState.set("ownerConnectionId", null);
  }, []);

  const setTimerDuration = useMutation(({ storage }, minutes: number) => {
    const timerState = storage.get("timer");
    if (timerState.get("running")) return;
    const durationMs = Math.max(1, Math.floor(minutes)) * 60 * 1000;
    timerState.set("durationMs", durationMs);
    timerState.set("remainingMs", durationMs);
    timerState.set("lastTickAt", null);
  }, []);

  const toggleMusic = useMutation(({ storage }) => {
    const timerState = storage.get("timer");
    const current = (timerState.get("musicOn") as boolean | undefined) ?? false;
    timerState.set("musicOn", !current);
  }, []);

  const claimTimerOwner = useMutation(
    ({ storage }, userId: string, connectionId: number | null) => {
      const timerState = storage.get("timer");
      if (!timerState.get("running")) return;
      timerState.set("ownerId", userId);
      timerState.set("ownerConnectionId", connectionId);
      timerState.set("lastTickAt", Date.now());
    },
    []
  );

  const toggleAdmin = useMutation(({ storage }, userId: string, actorId: string) => {
    const accessState = storage.get("access");
    const author = (accessState.get("authorId") as string | undefined) ?? "";
    if (!author || author !== actorId || author === userId) return;
    const admins =
      (accessState.get("admins") as string[] | undefined) ??
      (accessState.get("coAuthors") as string[] | undefined) ??
      [];
    const isAdmin = admins.includes(userId);
    const next = isAdmin ? admins.filter((id) => id !== userId) : [...admins, userId];
    accessState.set("admins", next);
    accessState.set("coAuthors", next);
  }, []);

  const toggleSortByVotes = useMutation(({ storage }) => {
    let settingsState = storage.get("settings") as LiveObject<{ sortByVotes: boolean }> | null;
    if (!settingsState) {
      settingsState = new LiveObject({ sortByVotes: false });
      storage.set("settings", settingsState);
    }
    const current = (settingsState.get("sortByVotes") as boolean | undefined) ?? false;
    settingsState.set("sortByVotes", !current);
  }, []);


  const dispatch = useCallback(async (command: RoomCommand) => {
    switch(command.type) {
      case "note.add": addNote(command.note); break;
      case "note.text": updateNoteText(command.noteId, command.text); break;
      case "note.vote": toggleVote(command.noteId,profile.id,command.enabled); break;
      case "note.reaction": toggleReaction(command.noteId,profile.id,command.sticker,command.enabled); break;
      case "note.action": updateActionDetails(command.noteId,command.details); break;
      case "title.set": updateTitle(command.value); break;
      case "theme.set": updateTheme(command.themeId); break;
      case "sort.set": if(state?.settings.sortByVotes !== command.enabled) toggleSortByVotes(); break;
      case "timer.start": startTimer(profile.id,self?.connectionId ?? null); break;
      case "timer.pause": stopTimer(); break;
      case "timer.reset": resetTimer(); break;
      case "timer.duration": setTimerDuration(command.minutes); break;
      case "timer.music": if(state?.timer.musicOn !== command.enabled) toggleMusic(); break;
      case "crew.set": registerInCrew({...command.profile,id:profile.id}); break;
      case "admin.set": if(Boolean(state?.access.admins.includes(command.userId)) !== command.enabled) toggleAdmin(command.userId,profile.id); break;
    }
  }, [state,profile.id,self?.connectionId,addNote,updateNoteText,toggleVote,toggleReaction,updateActionDetails,updateTitle,updateTheme,toggleSortByVotes,startTimer,stopTimer,resetTimer,setTimerDuration,toggleMusic,registerInCrew,toggleAdmin]);
  const updatePresence = useCallback((next:UserProfile) => update({userId:next.id,name:next.name,avatar:next.avatar,color:next.color}),[update]);
  useEffect(()=>{
    if(!state?.timer.running || !self) return;
    const active = [self,...others].some(member=>state.timer.ownerConnectionId != null ? member.connectionId===state.timer.ownerConnectionId : member.presence.userId===state.timer.ownerId);
    if(!active) claimTimerOwner(profile.id,self.connectionId);
  },[state?.timer.running,state?.timer.ownerConnectionId,state?.timer.ownerId,self,others,profile.id,claimTimerOwner]);
  useEffect(()=>{
    if(!state?.timer.running || state.timer.ownerConnectionId !== self?.connectionId) return;
    const id=window.setInterval(()=>tickTimer(),1000);
    return ()=>window.clearInterval(id);
  },[state?.timer.running,state?.timer.ownerConnectionId,self?.connectionId,tickTimer]);
  const members = useMemo(()=>[...(self?[self]:[]),...others].map(member=>({connectionId:String(member.connectionId),presence:{...member.presence}})),[self,others]);
  const value: RoomView = {state,mode:"legacy",provider:"liveblocks",revision:initial.revision,members,selfConnectionId:self?String(self.connectionId):null,status:connectionStatus==="connected"?"live":connectionStatus==="connecting"?"connecting":"delayed",error,pending:0,dispatch,updatePresence};
  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>;
}
