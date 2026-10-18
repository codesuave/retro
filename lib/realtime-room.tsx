"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createClient } from "@liveblocks/client";
import { Realtime, type TokenRequest } from "ably";
import type { UserProfile } from "./profile";
import type { Presence } from "./liveblocks";
import type { RoomBootstrap, RoomCommand, RoomState } from "./realtime-model";
import { roomEventRevision } from "./realtime-events";
import { createSnapshotRefresh } from "./snapshot-refresh";
import { createRosterRefresh, projectLocalRoomState, reconcileRoomSnapshot, reconcileRoster, sameRenderedSnapshot } from "./room-reconciliation";
import { LegacyRoom } from "./realtime-legacy";

export type RoomView = {
  state: RoomState | null;
  mode: RoomBootstrap["mode"];
  provider: RoomBootstrap["provider"];
  revision: number;
  canFacilitate?: boolean;
  members: Array<{ connectionId: string; presence: Presence }>;
  selfConnectionId: string | null;
  status: "connecting" | "live" | "delayed";
  error: string | null;
  pending: number;
  dispatch(command: RoomCommand): Promise<void>;
  updatePresence(profile: UserProfile): void;
  acceptSnapshot?: (snapshot: RoomBootstrap) => void;
  refreshSnapshot?: () => Promise<void>;
};
export const RoomContext = createContext<RoomView | null>(null);

export function useRetroRoom() {
  const value = useContext(RoomContext);
  if (!value) throw new Error("Retro room provider is missing.");
  return value;
}

export function RetroRoomProvider({ slug, initial, profile, children }: { slug: string; initial: RoomBootstrap; profile: UserProfile; children: ReactNode }) {
  return initial.mode === "legacy"
    ? <LegacyRoom initial={initial} profile={profile}>{children}</LegacyRoom>
    : <ManagedRoom slug={slug} initial={initial} profile={profile}>{children}</ManagedRoom>;
}

async function responseJSON<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`);
  return body as T;
}
function presenceOf(profile: UserProfile): Presence {
  return { userId: profile.id, name: profile.name || "Guest", avatar: profile.avatar, color: profile.color };
}
function parsePresence(value: unknown, userId: string): Presence {
  const data = (value && typeof value === "object" ? value : {}) as Partial<Presence>;
  return { userId, name: typeof data.name === "string" ? data.name : "Guest", avatar: typeof data.avatar === "string" ? data.avatar : "🌿", color: typeof data.color === "string" ? data.color : "#FCA54C" };
}

function ManagedRoom({ slug, initial, profile, children }: { slug: string; initial: RoomBootstrap; profile: UserProfile; children: ReactNode }) {
  const [bootstrap, setBootstrap] = useState(initial);
  const current = useRef(initial);
  const alive = useRef(true);
  const profileRef = useRef(profile);
  const [clockOffset, setClockOffset] = useState(() => Date.now() - initial.serverTime);
  const [members, setMembers] = useState<RoomView["members"]>([]);
  const [selfConnectionId, setSelfConnectionId] = useState<string | null>(null);
  const [status, setStatus] = useState<RoomView["status"]>("connecting");
  const [error, setError] = useState<string | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const targetRevision = useRef(initial.revision);
  const updateTransportPresence = useRef<(presence: Presence) => void>(() => {});

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const accept = useCallback((incoming: RoomBootstrap) => {
    if (!alive.current) return;
    const next = reconcileRoomSnapshot(current.current, incoming);
    if (!next) return;
    if (next.epoch > current.current.epoch) {
      targetRevision.current = next.revision;
      setStatus("connecting"); setMembers([]); setSelfConnectionId(null);
    }
    current.current = next;
    if (next.state.timer.lastTickAt != null) setClockOffset(Date.now() - next.serverTime);
    setBootstrap(previous => sameRenderedSnapshot(previous, next) ? previous : next);
  }, []);
  const loadSnapshot = useCallback(async () => responseJSON<RoomBootstrap>(await fetch(`/api/boards/${encodeURIComponent(slug)}/realtime`, { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(15000) })), [slug]);
  const acceptRefreshedSnapshot = useCallback((next: RoomBootstrap) => { accept(next); if (alive.current) setError(null); }, [accept]);
  const needsRefresh = useCallback(() => current.current.revision < targetRevision.current, []);
  const isActive = useCallback(() => alive.current, []);
  const onRefreshError = useCallback((cause: unknown) => { if (alive.current) { setStatus('delayed'); setError(cause instanceof Error ? cause.message : 'Could not refresh this room.'); } }, []);
  const refresher = useRef<ReturnType<typeof createSnapshotRefresh<RoomBootstrap>> | null>(null);
  useEffect(() => {
    let cancelled = false;
    const coordinator = createSnapshotRefresh({ load: loadSnapshot, accept: acceptRefreshedSnapshot, needsRefresh, isActive: () => !cancelled && isActive(), onError: onRefreshError });
    refresher.current = coordinator;
    return () => { cancelled = true; coordinator.cancel(); if (refresher.current === coordinator) refresher.current = null; };
  }, [loadSnapshot, acceptRefreshedSnapshot, needsRefresh, isActive, onRefreshError]);
  const refresh = useCallback(() => refresher.current?.refresh() ?? Promise.resolve(), []);
  const repair = useCallback(() => {
    void refresh().catch((cause: unknown) => { if (alive.current) { setStatus("delayed"); setError(cause instanceof Error ? cause.message : "Could not refresh this room."); } });
  }, [refresh]);

  useEffect(() => {
    const id = window.setInterval(() => { if (document.visibilityState === "visible") repair(); }, 15000);
    const focus = () => repair();
    window.addEventListener("focus", focus);
    window.addEventListener("online", focus);
    document.addEventListener("visibilitychange", focus);
    return () => { window.clearInterval(id); window.removeEventListener("focus", focus); window.removeEventListener("online", focus); document.removeEventListener("visibilitychange", focus); };
  }, [repair]);

  useEffect(() => {
    let cancelled = false;
    const activeEpoch = bootstrap.epoch;
    const transportActive = () => !cancelled && current.current.epoch === activeEpoch;
    const presence = presenceOf(profileRef.current);
    const failure = (cause: unknown) => { if (transportActive()) { setStatus("delayed"); setError(cause instanceof Error ? cause.message : "Realtime connection interrupted. Saved changes will refresh automatically."); } };
    const seenEvents = new Set<string>();
    const hint = (value: unknown) => {
      if (cancelled) return;
      const revision = roomEventRevision(value, current.current, seenEvents);
      if (revision === null) return;
      targetRevision.current = Math.max(targetRevision.current, revision);
      repair();
    };
    if (bootstrap.provider === "ably") {
      const client = new Realtime({ authCallback: (_params, callback) => {
        void fetch("/api/ably-auth", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, epoch: activeEpoch }) })
          .then(response => responseJSON<TokenRequest>(response))
          .then(token => callback(null, token)).catch(cause => callback(cause instanceof Error ? cause.message : "Ably authentication failed", null));
      } });
      const channel = client.channels.get(bootstrap.channel);
      const syncMembers = createRosterRefresh({
        load: () => channel.presence.get(),
        accept: entries => {
          setMembers(previous => reconcileRoster(previous, entries.map(entry => ({ connectionId: entry.connectionId, presence: parsePresence(entry.data, entry.clientId) }))));
          setSelfConnectionId(client.connection.id ?? null);
        },
        isActive: transportActive,
        onError: failure,
      });
      const connected = () => { if (transportActive()) { setStatus("live"); setSelfConnectionId(client.connection.id ?? null); } };
      const disconnected = () => { if (transportActive()) setStatus("delayed"); };
      client.connection.on("connected", connected);
      client.connection.on(["disconnected", "suspended", "failed"], disconnected);
      channel.on("attached", () => { if (!cancelled) { repair(); void channel.presence.enter(presenceOf(profileRef.current)).then(syncMembers).catch(failure); } });
      channel.on(["failed", "suspended"], disconnected);
      const receive = (message: { data?: unknown }) => hint(message.data);
      void channel.subscribe("board.changed", receive).then(() => { if (!cancelled) { repair(); void channel.presence.enter(presence).then(syncMembers).catch(failure); } }).catch(failure);
      void channel.presence.subscribe(() => { void syncMembers(); }).catch(failure);
      updateTransportPresence.current = next => { void channel.presence.update(next).catch(failure); };
      return () => { cancelled = true; updateTransportPresence.current = () => {}; client.close(); };
    }
    const client = createClient({authEndpoint: async room => {
      const response = await fetch("/api/liveblocks-auth", {method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({room,slug,epoch:activeEpoch,user:profileRef.current})});
      return responseJSON(response);
    }});
    const { room, leave } = client.enterRoom<Presence>(bootstrap.roomId, {initialPresence:presence});
    const syncMembers = () => {
      if(!transportActive()) return;
      const self = room.getSelf();
      setSelfConnectionId(self ? String(self.connectionId) : null);
      const entries = [...(self ? [self] : []), ...room.getOthers()].map(member=>({connectionId:String(member.connectionId),presence:parsePresence(member.presence,member.id || member.presence.userId)}));
      setMembers(previous => reconcileRoster(previous, entries));
    };
    const unsubscribers = [
      room.subscribe("event", ({event})=>hint(event)),
      room.subscribe("others", syncMembers),
      room.subscribe("my-presence", syncMembers),
      room.subscribe("status", next=>{ if (!cancelled) { setStatus(next==="connected"?"live":"delayed"); syncMembers(); if(next==="connected") repair(); } }),
      room.subscribe("error", failure)
    ];
    updateTransportPresence.current = next => room.updatePresence(next);
    repair();
    return () => { cancelled = true; updateTransportPresence.current = () => {}; unsubscribers.forEach(unsubscribe=>unsubscribe()); leave(); };
  }, [bootstrap.provider, bootstrap.epoch, bootstrap.roomId, bootstrap.channel, slug, repair]);

  const dispatch = useCallback((command: RoomCommand): Promise<void> => {
    const commandId = crypto.randomUUID();
    const epoch = current.current.epoch;
    setPending(value => value + 1);
    const task = queue.current.then(async () => {
      if (!alive.current) throw new Error("Room has closed. Your draft has been kept.");
      const body = JSON.stringify({ commandId, epoch, command });
      let response: Response;
      try {
        response = await fetch(`/api/boards/${encodeURIComponent(slug)}/commands`, { method: "POST", credentials:"same-origin", headers: { "Content-Type": "application/json" }, body });
      } catch {
        response = await fetch(`/api/boards/${encodeURIComponent(slug)}/commands`, { method: "POST", credentials:"same-origin", headers: { "Content-Type": "application/json" }, body });
      }
      const next = await responseJSON<RoomBootstrap>(response);
      accept(next);
      if (alive.current) setCommandError(null);
    }).catch((cause: unknown) => {
      if (alive.current && !command.type.startsWith("game.")) setCommandError(cause instanceof Error ? cause.message : "Could not save your change. Your draft has been kept.");
      repair();
      throw cause;
    }).finally(() => { if (alive.current) setPending(value => value - 1); });
    queue.current = task.catch(() => {});
    return task;
  }, [slug, accept, repair]);
  const updatePresence = useCallback((next: UserProfile) => { profileRef.current = next; updateTransportPresence.current(presenceOf(next)); }, []);
  const state = useMemo(() => projectLocalRoomState(bootstrap.state, clockOffset), [bootstrap.state, clockOffset]);
  const value: RoomView = { state, mode: "managed", provider: bootstrap.provider, revision: bootstrap.revision, canFacilitate: bootstrap.canFacilitate, members, selfConnectionId, status, error: commandError ?? error, pending, dispatch, updatePresence, acceptSnapshot: accept, refreshSnapshot: refresh };
  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>;
}
