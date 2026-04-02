"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties
} from "react";
import { LiveList, LiveObject } from "@liveblocks/client";
import {
  actionStatusOptions,
  type ActionStatus,
  createId,
  energyOptions,
  getBoardStats,
  getThemeById,
  getRandomPrompt,
  normalizeActionStatus,
  normalizeSnapshot,
  pickRandomThemeId,
  stickerOptions,
  titleFromSlug,
  RetroCategory,
  RetroBoardSnapshot,
  RetroNote,
  Energy
} from "@/lib/retro";
import {
  RoomProvider,
  useMutation,
  useOthers,
  useSelf,
  useStorage,
  useUpdateMyPresence
} from "@/lib/liveblocks";
import {
  avatarOptions,
  colorOptions,
  initialsFromName,
  loadProfile,
  sanitizeName,
  saveProfile,
  type UserProfile
} from "@/lib/profile";
import type { SessionUser } from "@/lib/session";

const categoryOrder: RetroCategory[] = ["well", "didnt", "action"];
const defaultDurationMs = 10 * 60 * 1000;
const emptyAdmins: string[] = [];

type RetroBoardProps = {
  slug: string;
  boardTitle: string;
  initialSnapshot: RetroBoardSnapshot | null;
  sessionUser?: SessionUser | null;
};

type Participant = {
  id: string;
  name: string;
  avatar: string;
  color: string;
  isSelf?: boolean;
};

type CelebrationBurst = {
  id: string;
  emoji: string;
  left: number;
  top: number;
  delay: number;
  size: number;
  drift: number;
  driftMid: number;
  rise: number;
  riseMid: number;
};

const celebrationEmojis = ["🎉", "✨", "🌼", "🎆", "💥"];

export default function RetroBoard({
  slug,
  boardTitle,
  initialSnapshot,
  sessionUser
}: RetroBoardProps) {
  const [profile, setProfile] = useState<UserProfile>(() => {
    const loaded = loadProfile(slug);
    if (!sessionUser) return loaded;
    const isSameUser = loaded.id === sessionUser.id;
    const next = {
      ...loaded,
      id: sessionUser.id,
      name: isSameUser ? loaded.name || sessionUser.name : sessionUser.name
    };
    saveProfile(next, slug);
    return next;
  });
  const normalizedSnapshot = useMemo(
    () => normalizeSnapshot(initialSnapshot, sessionUser?.id ?? profile.id),
    [initialSnapshot, profile.id, sessionUser?.id]
  );
  const [initialThemeId] = useState(() => normalizedSnapshot.themeId || pickRandomThemeId());
  const [initialPresence] = useState(() => ({
    userId: profile.id,
    name: profile.name || "Guest",
    avatar: profile.avatar,
    color: profile.color
  }));
  const [initialStorage] = useState(() => ({
    notes: new LiveList<LiveObject<RetroNote>>(
      normalizedSnapshot.notes.map((note) => new LiveObject(note))
    ),
    timer: new LiveObject({
      running: false,
      remainingMs: defaultDurationMs,
      durationMs: defaultDurationMs,
      lastTickAt: null,
      musicOn: false,
      ownerId: null,
      ownerConnectionId: null
    }),
    title: new LiveObject({ value: boardTitle || titleFromSlug(slug) }),
    theme: new LiveObject({ id: initialThemeId }),
    access: new LiveObject({
      authorId: normalizedSnapshot.access.authorId || profile.id,
      admins: normalizedSnapshot.access.admins,
      coAuthors: normalizedSnapshot.access.admins
    }),
    settings: new LiveObject({ sortByVotes: normalizedSnapshot.settings.sortByVotes })
  }));

  return (
    <RoomProvider id={slug} initialPresence={initialPresence} initialStorage={initialStorage}>
      <RetroBoardContent
        slug={slug}
        boardTitle={boardTitle}
        initialSnapshot={normalizedSnapshot}
        profile={profile}
        setProfile={setProfile}
        initialThemeId={initialThemeId}
        sessionUser={sessionUser ?? null}
      />
    </RoomProvider>
  );
}

function RetroBoardContent({
  slug,
  boardTitle,
  initialSnapshot,
  profile,
  setProfile,
  initialThemeId,
  sessionUser
}: {
  slug: string;
  boardTitle: string;
  initialSnapshot: RetroBoardSnapshot;
  profile: UserProfile;
  setProfile: React.Dispatch<React.SetStateAction<UserProfile>>;
  initialThemeId: string;
  sessionUser: SessionUser | null;
}) {
  const router = useRouter();
  const notes = useStorage((root) => {
    const list = root.notes;
    if (!list) return null;
    if (typeof (list as { map?: unknown }).map === "function") {
      return (list as Array<unknown>).map((note) => {
        const item = note as { toObject?: () => RetroNote };
        return typeof item?.toObject === "function" ? item.toObject() : (note as RetroNote);
      });
    }
    if (typeof (list as { get?: unknown }).get === "function") {
      const output: RetroNote[] = [];
      const liveList = list as unknown as { length: number; get: (index: number) => unknown };
      for (let index = 0; index < liveList.length; index += 1) {
        const note = liveList.get(index) as { toObject?: () => RetroNote };
        output.push(typeof note?.toObject === "function" ? note.toObject() : (note as RetroNote));
      }
      return output;
    }
    return null;
  });
  const timerState = useStorage((root) => {
    const timer = root.timer;
    if (!timer) return null;
    return {
      running: readLiveField<boolean>(timer, "running", false),
      remainingMs: readLiveField<number>(timer, "remainingMs", defaultDurationMs),
      durationMs: readLiveField<number>(timer, "durationMs", defaultDurationMs),
      lastTickAt: readLiveField<number | null>(timer, "lastTickAt", null),
      musicOn: readLiveField<boolean>(timer, "musicOn", false),
      ownerId: readLiveField<string | null>(timer, "ownerId", null),
      ownerConnectionId: readLiveField<number | null>(timer, "ownerConnectionId", null)
    };
  });
  const access = useStorage((root) => {
    const accessState = root.access;
    if (!accessState) return null;
    const admins = readLiveField<string[] | null>(
      accessState as unknown as { get?: (key: string) => string[] | null },
      "admins",
      null
    );
    return {
      authorId: readLiveField<string>(accessState, "authorId", ""),
      admins: admins ?? readLiveField<string[]>(accessState, "coAuthors", [])
    };
  });
  const titleValue = useStorage((root) => {
    const title = root.title;
    if (!title) return null;
    return readLiveField<string>(title, "value", boardTitle || titleFromSlug(slug));
  });
  const themeId = useStorage((root) => {
    const theme = root.theme;
    if (!theme) return initialThemeId;
    return readLiveField<string>(theme, "id", initialThemeId);
  });
  const settings = useStorage((root) => {
    const settingsState = root.settings;
    if (!settingsState) return null;
    return {
      sortByVotes: readLiveField<boolean>(settingsState, "sortByVotes", false)
    };
  });
  const updateMyPresence = useUpdateMyPresence();
  const others = useOthers();
  const self = useSelf();
  const isTimerRunning = timerState?.running ?? false;
  const timerOwnerId = timerState?.ownerId ?? null;
  const timerOwnerConnectionId = timerState?.ownerConnectionId ?? null;
  const selfConnectionId = self?.connectionId ?? null;
  const authorId = access?.authorId ?? "";
  const admins = access?.admins ?? emptyAdmins;
  const isAuthor = authorId === profile.id;
  const isAdmin = isAuthor || admins.includes(profile.id);
  const canControlTimer = isAdmin;
  const canManageBoard = isAdmin || sessionUser?.activeGroup?.role === "admin";
  const sortByVotes = settings?.sortByVotes ?? false;

  const [drafts, setDrafts] = useState<Record<RetroCategory, string>>({
    well: "",
    didnt: "",
    action: ""
  });
  const [energies, setEnergies] = useState<Record<RetroCategory, Energy>>({
    well: "mid",
    didnt: "mid",
    action: "mid"
  });
  const [prompts, setPrompts] = useState<Record<RetroCategory, string>>({
    well: getRandomPrompt("well"),
    didnt: getRandomPrompt("didnt"),
    action: getRandomPrompt("action")
  });
  const [celebrations, setCelebrations] = useState<CelebrationBurst[]>([]);
  const celebrationTimer = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [copyStatus, setCopyStatus] = useState("");
  const [recentCategory, setRecentCategory] = useState<RetroCategory | null>(null);
  const highlightTimer = useRef<number | null>(null);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [showAccess, setShowAccess] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [boardStatus, setBoardStatus] = useState("");
  const [archiveStatus, setArchiveStatus] = useState("");
  const titleSyncTimer = useRef<number | null>(null);
  const snapshotSyncTimer = useRef<number | null>(null);
  const lastSyncedTitle = useRef<string | null>(null);
  const lastArchivedFingerprint = useRef<string>(JSON.stringify(initialSnapshot));
  const [isDeletingBoard, setIsDeletingBoard] = useState(false);
  const [isMusicMuted, setIsMusicMuted] = useState(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const musicNodesRef = useRef<{
    osc1: OscillatorNode;
    osc2: OscillatorNode;
    gain: GainNode;
    filter: BiquadFilterNode;
  } | null>(null);
  const prevRemainingRef = useRef<number | null>(null);

  useEffect(() => {
    updateMyPresence({
      userId: profile.id,
      name: profile.name || "Guest",
      avatar: profile.avatar,
      color: profile.color
    });
  }, [profile, updateMyPresence]);

  useEffect(() => {
    if (!isTimerRunning) return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [isTimerRunning]);

  const participants = useMemo(() => {
    const map = new Map<string, Participant>();
    const addParticipant = (presence: Participant | null, fallbackId: string, isSelf = false) => {
      if (!presence) return;
      const userId = presence.id || fallbackId;
      map.set(userId, { ...presence, id: userId, isSelf });
    };

    if (self?.presence) {
      addParticipant(
        {
          id: self.presence.userId || "self",
          name: self.presence.name || "Guest",
          avatar: self.presence.avatar || "🌿",
          color: self.presence.color || "#FCA54C",
          isSelf: true
        },
        "self",
        true
      );
    }

    others.forEach((other) => {
      const presence = other.presence;
      if (!presence) return;
      addParticipant(
        {
          id: presence.userId || String(other.connectionId),
          name: presence.name || "Guest",
          avatar: presence.avatar || "🌿",
          color: presence.color || "#FCA54C"
        },
        String(other.connectionId)
      );
    });

    return Array.from(map.values());
  }, [others, self]);

  const participantById = useMemo(() => {
    return new Map(participants.map((entry) => [entry.id, entry]));
  }, [participants]);

  const activeConnectionIds = useMemo(() => {
    const ids = new Set<number>();
    if (selfConnectionId != null) {
      ids.add(selfConnectionId);
    }
    others.forEach((other) => ids.add(other.connectionId));
    return ids;
  }, [others, selfConnectionId]);

  const notesByCategory = useMemo(() => {
    const base: Record<RetroCategory, RetroNote[]> = {
      well: [],
      didnt: [],
      action: []
    };
    (notes ?? []).forEach((note) => base[note.category].push(note));
    (Object.keys(base) as RetroCategory[]).forEach((category) => {
      base[category].sort((a, b) => {
        if (category === "action") {
          const statusDiff = actionSortRank(a) - actionSortRank(b);
          if (statusDiff !== 0) return statusDiff;
        }
        if (sortByVotes && category !== "action") {
          const voteDiff = getVoters(b).length - getVoters(a).length;
          if (voteDiff !== 0) return voteDiff;
        }
        return b.createdAt - a.createdAt;
      });
    });
    return base;
  }, [notes, sortByVotes]);

  const theme = useMemo(
    () => getThemeById(themeId ?? initialThemeId),
    [themeId, initialThemeId]
  );
  const boardStats = useMemo(() => getBoardStats(notes ?? []), [notes]);
  const archiveSnapshot = useMemo(
    () =>
      normalizeSnapshot(
        {
          notes: notes ?? [],
          themeId: themeId ?? initialThemeId,
          settings: { sortByVotes },
          access: { authorId: authorId || profile.id, admins }
        },
        authorId || profile.id
      ),
    [admins, authorId, initialThemeId, notes, profile.id, sortByVotes, themeId]
  );
  const archiveFingerprint = useMemo(() => JSON.stringify(archiveSnapshot), [archiveSnapshot]);

  const updateTitle = useMutation(({ storage }, value: string) => {
    const titleStore = storage.get("title");
    titleStore.set("value", value.slice(0, 60));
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
    ({ storage }, noteId: string, userId: string) => {
      const list = storage.get("notes");
      for (let index = 0; index < list.length; index += 1) {
        const note = list.get(index);
        if (!note) continue;
        if (note.get("id") !== noteId) continue;
        if (note.get("category") === "action") return;
        const voters = note.get("voters") as string[] | undefined;
        const legacyVotes = note.get("votes") as Record<string, string> | undefined;
        const seedVoters = voters ?? (legacyVotes ? Object.keys(legacyVotes) : []);
        const hasVoted = seedVoters.includes(userId);
        const next = hasVoted
          ? seedVoters.filter((id) => id !== userId)
          : Array.from(new Set([...seedVoters, userId]));
        note.set("voters", next);
        break;
      }
    },
    []
  );

  const toggleReaction = useMutation(
    ({ storage }, noteId: string, userId: string, sticker: string) => {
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
        next[sticker] = current.includes(userId)
          ? current.filter((id) => id !== userId)
          : [...current, userId];
        note.set("reactions", next);
        break;
      }
    },
    []
  );

  const toggleComplete = useMutation(({ storage }, noteId: string) => {
    const list = storage.get("notes");
    for (let index = 0; index < list.length; index += 1) {
      const note = list.get(index);
      if (!note) continue;
      if (note.get("id") !== noteId) continue;
      const isDone = normalizeActionStatus({
        category: "action",
        actionStatus: note.get("actionStatus") as ActionStatus | undefined,
        completed: Boolean(note.get("completed"))
      }) === "done";
      const nextStatus = isDone ? "open" : "done";
      note.set("actionStatus", nextStatus);
      note.set("completed", nextStatus === "done");
      note.set("completedAt", nextStatus === "done" ? Date.now() : undefined);
      break;
    }
  }, []);

  const updateActionDetails = useMutation(
    (
      { storage },
      noteId: string,
      payload: {
        ownerId?: string;
        ownerName?: string;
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

  const handleVote = useCallback(
    (noteId: string) => {
      toggleVote(noteId, profile.id);
    },
    [toggleVote, profile.id]
  );

  const handleToggleReaction = useCallback(
    (noteId: string, sticker: string) => {
      toggleReaction(noteId, profile.id, sticker);
    },
    [toggleReaction, profile.id]
  );

  const handleUpdateText = useCallback(
    (noteId: string, text: string) => {
      updateNoteText(noteId, text);
    },
    [updateNoteText]
  );

  const handleToggleComplete = useCallback(
    (noteId: string) => {
      toggleComplete(noteId);
    },
    [toggleComplete]
  );

  const handleUpdateActionDetails = useCallback(
    (
      noteId: string,
      payload: {
        ownerId?: string;
        ownerName?: string;
        actionStatus?: ActionStatus;
      }
    ) => {
      updateActionDetails(noteId, payload);
    },
    [updateActionDetails]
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

  useEffect(() => {
    if (!isTimerRunning) return;
    const ownerActive =
      timerOwnerConnectionId != null
        ? activeConnectionIds.has(timerOwnerConnectionId)
        : timerOwnerId
          ? participantById.has(timerOwnerId)
          : false;
    if (!ownerActive && canControlTimer) {
      claimTimerOwner(profile.id, selfConnectionId);
    }
  }, [
    isTimerRunning,
    timerOwnerConnectionId,
    timerOwnerId,
    activeConnectionIds,
    participantById,
    canControlTimer,
    profile.id,
    selfConnectionId,
    claimTimerOwner
  ]);

  useEffect(() => {
    if (!isTimerRunning) return;
    if (timerOwnerConnectionId == null || timerOwnerConnectionId !== selfConnectionId) return;
    const interval = window.setInterval(() => tickTimer(), 1000);
    return () => window.clearInterval(interval);
  }, [isTimerRunning, timerOwnerConnectionId, selfConnectionId, tickTimer]);

  const handleNameChange = (value: string) => {
    setProfile((prev) => (prev.nameLocked ? prev : { ...prev, name: value }));
  };

  const handleNameSave = () => {
    setProfile((prev) => {
      if (prev.nameLocked) return prev;
      const trimmed = sanitizeName(prev.name);
      if (!trimmed) return prev;
      const next = { ...prev, name: trimmed, nameLocked: true };
      saveProfile(next, slug);
      return next;
    });
  };

  const handleAvatarChange = (avatar: string) => {
    setProfile((prev) => {
      const next = { ...prev, avatar };
      saveProfile(next, slug);
      return next;
    });
  };

  const handleColorChange = (color: string) => {
    setProfile((prev) => {
      const next = { ...prev, color };
      saveProfile(next, slug);
      return next;
    });
  };

  const ensureAudioContext = useCallback(async () => {
    if (typeof window === "undefined") return null;
    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContext();
    }
    if (audioContextRef.current.state === "suspended") {
      try {
        await audioContextRef.current.resume();
      } catch {
        return audioContextRef.current;
      }
    }
    return audioContextRef.current;
  }, []);

  const stopAmbient = useCallback(() => {
    if (!musicNodesRef.current) return;
    try {
      musicNodesRef.current.osc1.stop();
      musicNodesRef.current.osc2.stop();
    } catch {
      // no-op
    }
    musicNodesRef.current.osc1.disconnect();
    musicNodesRef.current.osc2.disconnect();
    musicNodesRef.current.filter.disconnect();
    musicNodesRef.current.gain.disconnect();
    musicNodesRef.current = null;
  }, []);

  const startAmbient = useCallback(async () => {
    const context = await ensureAudioContext();
    if (!context || musicNodesRef.current) return;
    const gain = context.createGain();
    gain.gain.value = 0.035;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 500;
    const osc1 = context.createOscillator();
    osc1.type = "sine";
    osc1.frequency.value = 174;
    const osc2 = context.createOscillator();
    osc2.type = "sine";
    osc2.frequency.value = 220;
    osc2.detune.value = 6;
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    osc1.start();
    osc2.start();
    musicNodesRef.current = { osc1, osc2, gain, filter };
  }, [ensureAudioContext]);

  const playTing = useCallback(async () => {
    const context = await ensureAudioContext();
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 880;
    gain.gain.value = 0.05;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.35);
  }, [ensureAudioContext]);

  const handleCopy = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyStatus("Invite link copied");
    } catch {
      setCopyStatus("Copy failed");
    }
    window.setTimeout(() => setCopyStatus(""), 1800);
  };

  const handleToggleBoardAdmin = async (targetUserId: string, isCurrentlyAdmin: boolean) => {
    if (!isAuthor) return;
    setAccessError("");
    toggleAdmin(targetUserId, profile.id);
    try {
      const response = await fetch(`/api/boards/${encodeURIComponent(slug)}/admins`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: targetUserId, makeAdmin: !isCurrentlyAdmin })
      });
      if (!response.ok) {
        throw new Error("Could not update admin access.");
      }
    } catch {
      toggleAdmin(targetUserId, profile.id);
      setAccessError("Could not update board admin access. Try again.");
    }
  };

  const handleDeleteBoard = async () => {
    if (!canManageBoard || isDeletingBoard) return;
    const confirmed = window.confirm(
      "Delete this board? This will remove it from previous retros. Live notes in the room will also become inaccessible."
    );
    if (!confirmed) return;
    setIsDeletingBoard(true);
    setBoardStatus("");
    try {
      const response = await fetch(`/api/boards/${encodeURIComponent(slug)}`, {
        method: "DELETE"
      });
      if (!response.ok) {
        throw new Error("Delete failed");
      }
      router.push("/");
      router.refresh();
    } catch {
      setBoardStatus("Could not delete board.");
      setIsDeletingBoard(false);
    }
  };

  const triggerCelebration = () => {
    const bursts: CelebrationBurst[] = Array.from({ length: 32 }).map(() => {
      const drift = (Math.random() - 0.5) * 240;
      const rise = -(Math.random() * 220 + 180);
      return {
      id: createId(),
      emoji: celebrationEmojis[Math.floor(Math.random() * celebrationEmojis.length)] ?? "🎉",
      left: Math.random() * 92 + 4,
      top: Math.random() * 70 + 10,
      delay: Math.random() * 320,
      size: Math.random() * 18 + 18,
      drift,
      driftMid: drift * 0.6,
      rise,
      riseMid: rise * 0.6
    };
    });
    setCelebrations(bursts);
    if (celebrationTimer.current) {
      window.clearTimeout(celebrationTimer.current);
    }
    celebrationTimer.current = window.setTimeout(() => setCelebrations([]), 2400);
  };

  const handleAddNote = (category: RetroCategory) => {
    const text = drafts[category].trim();
    if (!text) return;

    const safeName = sanitizeName(profile.name) || "Anonymous";
    const note: RetroNote = {
      id: createId(),
      category,
      text,
      authorId: profile.id,
      author: safeName,
      avatar: profile.avatar,
      color: profile.color,
      createdAt: Date.now(),
      energy: energies[category],
      voters: [],
      reactions: {},
      completed: category === "action" ? false : undefined,
      actionStatus: category === "action" ? "open" : undefined,
      ownerId: category === "action" ? profile.id : undefined,
      ownerName: category === "action" ? safeName : undefined
    };

    addNote(note);
    if (category === "well") {
      triggerCelebration();
    }
    setDrafts((prev) => ({ ...prev, [category]: "" }));
    setPrompts((prev) => ({ ...prev, [category]: getRandomPrompt(category) }));
    setRecentCategory(category);

    if (highlightTimer.current) {
      window.clearTimeout(highlightTimer.current);
    }
    highlightTimer.current = window.setTimeout(() => setRecentCategory(null), 1200);
  };

  const handlePromptShuffle = (category: RetroCategory) => {
    setPrompts((prev) => ({ ...prev, [category]: getRandomPrompt(category) }));
  };

  const handleDraftChange = (category: RetroCategory, value: string) => {
    setDrafts((prev) => ({ ...prev, [category]: value }));
  };

  const handleEnergyChange = (category: RetroCategory, value: Energy) => {
    setEnergies((prev) => ({ ...prev, [category]: value }));
  };

  const shouldPlayMusic = Boolean(timerState?.running && timerState.musicOn && !isMusicMuted);
  const remainingMs = timerState?.remainingMs ?? null;

  useEffect(() => {
    if (shouldPlayMusic) {
      void startAmbient();
      return;
    }
    stopAmbient();
  }, [shouldPlayMusic, startAmbient, stopAmbient]);

  useEffect(() => {
    if (remainingMs == null) return;
    const previous = prevRemainingRef.current;
    if (previous != null && previous > 0 && remainingMs === 0) {
      void playTing();
    }
    prevRemainingRef.current = remainingMs;
  }, [playTing, remainingMs]);

  useEffect(() => {
    if (!canManageBoard || titleValue == null) return;
    if (lastSyncedTitle.current == null) {
      lastSyncedTitle.current = titleValue;
      return;
    }
    if (titleValue === lastSyncedTitle.current) return;
    if (titleSyncTimer.current) {
      window.clearTimeout(titleSyncTimer.current);
    }
    titleSyncTimer.current = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/boards/${encodeURIComponent(slug)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: titleValue })
        });
        if (!response.ok) {
          throw new Error("Rename failed");
        }
        lastSyncedTitle.current = titleValue;
        setBoardStatus("Board title saved");
        window.setTimeout(() => setBoardStatus(""), 1800);
      } catch {
        setBoardStatus("Could not save board title");
      }
    }, 700);
  }, [canManageBoard, slug, titleValue]);

  useEffect(() => {
    if (!notes) return;
    if (archiveFingerprint === lastArchivedFingerprint.current) return;
    if (snapshotSyncTimer.current) {
      window.clearTimeout(snapshotSyncTimer.current);
    }
    snapshotSyncTimer.current = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/boards/${encodeURIComponent(slug)}/snapshot`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ snapshot: archiveSnapshot })
        });
        if (!response.ok) {
          throw new Error("Snapshot save failed");
        }
        lastArchivedFingerprint.current = archiveFingerprint;
        setArchiveStatus("Archive updated");
        window.setTimeout(() => setArchiveStatus(""), 1600);
      } catch {
        setArchiveStatus("Archive sync pending");
      }
    }, 900);

    return () => {
      if (snapshotSyncTimer.current) {
        window.clearTimeout(snapshotSyncTimer.current);
      }
    };
  }, [archiveFingerprint, archiveSnapshot, notes, slug]);

  useEffect(() => {
    return () => {
      stopAmbient();
      if (celebrationTimer.current) {
        window.clearTimeout(celebrationTimer.current);
      }
      if (highlightTimer.current) {
        window.clearTimeout(highlightTimer.current);
      }
      if (titleSyncTimer.current) {
        window.clearTimeout(titleSyncTimer.current);
      }
      if (snapshotSyncTimer.current) {
        window.clearTimeout(snapshotSyncTimer.current);
      }
    };
  }, [stopAmbient]);

  if (!notes || !timerState || titleValue == null) {
    return (
      <div className="flex min-h-screen items-center justify-center px-6">
        <div className="glass-panel w-full max-w-md p-6 text-center">
          <p className="text-sm text-slate-600">Blooming your board...</p>
        </div>
      </div>
    );
  }

  const durationMs = timerState.durationMs || defaultDurationMs;
  const displayRemainingMs =
    isTimerRunning && timerState.lastTickAt != null
      ? Math.max(timerState.remainingMs - (now - timerState.lastTickAt), 0)
      : timerState.remainingMs;
  const timerDisplay = formatDuration(displayRemainingMs);
  const progress =
    durationMs > 0 ? Math.min(1, Math.max(0, displayRemainingMs / durationMs)) : 0;

  return (
    <div className="px-6 py-10">
      {celebrations.length ? (
        <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
          {celebrations.map((burst) => (
            <span
              key={burst.id}
              className="celebration-burst"
              style={
                {
                  left: `${burst.left}%`,
                  top: `${burst.top}%`,
                  animationDelay: `${burst.delay}ms`,
                  fontSize: `${burst.size}px`,
                  "--drift": `${burst.drift}px`,
                  "--drift-mid": `${burst.driftMid}px`,
                  "--rise": `${burst.rise}px`,
                  "--rise-mid": `${burst.riseMid}px`
                } as CSSProperties
              }
            >
              {burst.emoji}
            </span>
          ))}
        </div>
      ) : null}
      <div className="mx-auto flex max-w-6xl flex-col gap-8">
        <header className="glass-panel p-6">
          <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
            <div className="space-y-3">
              <Link href="/" className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-500">
                Retro Bloom
              </Link>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  value={titleValue}
                  onChange={(event) => {
                    if (canManageBoard) {
                      updateTitle(event.target.value);
                    }
                  }}
                  readOnly={!canManageBoard}
                  className={`w-full max-w-md rounded-2xl border border-white/70 bg-white/80 px-4 py-2 text-2xl font-display text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-amber-300 ${
                    !canManageBoard ? "cursor-not-allowed opacity-80" : ""
                  }`}
                  placeholder="Give this retro a name"
                />
                <span className="chip">Board code: {slug}</span>
                <span className="chip">Theme: {theme.name}</span>
                {canManageBoard ? (
                  <button
                    onClick={handleDeleteBoard}
                    disabled={isDeletingBoard}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                      isDeletingBoard
                        ? "cursor-not-allowed border-slate-300 bg-white/60 text-slate-400"
                        : "border-rose-300 bg-rose-50 text-rose-700"
                    }`}
                  >
                    {isDeletingBoard ? "Deleting..." : "Delete board"}
                  </button>
                ) : null}
              </div>
              {boardStatus ? <p className="text-xs font-medium text-slate-600">{boardStatus}</p> : null}
              {archiveStatus ? <p className="text-xs font-medium text-slate-500">{archiveStatus}</p> : null}
              {!canManageBoard ? (
                <p className="text-xs text-slate-500">Only board admins can rename or delete this board.</p>
              ) : null}
              <p className="text-sm text-slate-600">
                Invite your crew, drop notes, and convert the sparks into seeds you can nurture.
              </p>
              <div className="flex flex-wrap gap-2">
                <span className="chip">{boardStats.noteCount} notes</span>
                <span className="chip">{boardStats.openActionCount} open actions</span>
                <span className="chip">{boardStats.completedActionCount} planted</span>
                {boardStats.carriedActionCount ? (
                  <span className="chip">{boardStats.carriedActionCount} carried over</span>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {participants.length ? (
                  participants.map((entry) => (
                    <span key={entry.id} className="chip">
                      <AvatarCircle avatar={entry.avatar} color={entry.color} name={entry.name} />
                      {entry.name}
                      {entry.isSelf ? " (you)" : ""}
                      {entry.id === authorId ? (
                        <span className="text-[10px] uppercase text-slate-500">Creator</span>
                      ) : admins.includes(entry.id) ? (
                        <span className="text-[10px] uppercase text-slate-500">Admin</span>
                      ) : null}
                    </span>
                  ))
                ) : (
                  <span className="chip">No crew yet. Add your name to show up here.</span>
                )}
              </div>
              {isAuthor ? (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setShowAccess((prev) => !prev)}
                      className="rounded-full border border-white/70 bg-white/80 px-3 py-1 text-xs font-semibold text-slate-600"
                    >
                      {showAccess ? "Hide access" : "Manage access"}
                    </button>
                    <button
                      onClick={() => toggleSortByVotes()}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                        sortByVotes
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-white/70 bg-white/80 text-slate-600"
                      }`}
                    >
                      {sortByVotes ? "Sorted by votes" : "Sort by votes"}
                    </button>
                  </div>
                  {showAccess ? (
                    <div className="space-y-3 rounded-2xl border border-white/70 bg-white/80 p-3 text-xs text-slate-600">
                      <p className="text-[11px] uppercase tracking-[0.2em] text-slate-500">
                        Click a teammate to toggle admin
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {participants
                          .filter((entry) => entry.id !== authorId)
                          .map((entry) => {
                            const isAdminEntry = admins.includes(entry.id);
                            return (
                              <button
                                key={entry.id}
                                onClick={() => handleToggleBoardAdmin(entry.id, isAdminEntry)}
                                className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-left transition ${
                                  isAdminEntry
                                    ? "border-slate-900 bg-slate-900 text-white"
                                    : "border-white/70 bg-white/70 text-slate-600 hover:border-slate-300"
                                }`}
                              >
                                <span className="flex items-center gap-2">
                                  <AvatarCircle
                                    avatar={entry.avatar}
                                    color={entry.color}
                                    name={entry.name}
                                    size="sm"
                                  />
                                  {entry.name}
                                </span>
                                <span className="text-[10px] font-semibold uppercase tracking-[0.2em]">
                                  {isAdminEntry ? "Admin" : "Make admin"}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                      {!participants.filter((entry) => entry.id !== authorId).length ? (
                        <p className="text-xs text-slate-500">Invite teammates to grant access.</p>
                      ) : null}
                      {accessError ? <p className="text-xs font-semibold text-rose-600">{accessError}</p> : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex w-full max-w-sm flex-col gap-4">
              <div className="rounded-2xl border border-white/70 bg-white/70 p-4 shadow-sm">
                <label className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-500">
                  Your profile
                </label>
                <div className="mt-3 flex items-center gap-3">
                  <AvatarCircle
                    avatar={profile.avatar}
                    color={profile.color}
                    name={profile.name || "Guest"}
                    size="lg"
                  />
                  <div className="flex-1">
                    <input
                      value={profile.name}
                      onChange={(event) => handleNameChange(event.target.value)}
                      onBlur={handleNameSave}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          handleNameSave();
                        }
                      }}
                      readOnly={profile.nameLocked}
                      className={`w-full rounded-xl border border-white/70 bg-white/80 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200 ${
                        profile.nameLocked ? "cursor-not-allowed opacity-70" : ""
                      }`}
                      placeholder="Add your name to join"
                    />
                  </div>
                </div>
                {profile.nameLocked ? (
                  <p className="mt-2 text-xs font-medium text-slate-500">Name locked for this board.</p>
                ) : null}
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                    Emoji + color
                  </span>
                  <button
                    onClick={() => setShowAvatarPicker((prev) => !prev)}
                    className="rounded-full border border-white/70 bg-white/80 px-3 py-1 text-xs font-semibold text-slate-600"
                  >
                    {showAvatarPicker ? "Close" : "Customize"}
                  </button>
                </div>
                {showAvatarPicker ? (
                  <>
                    <div className="mt-3 grid grid-cols-5 gap-2">
                      {avatarOptions.map((avatar) => (
                        <button
                          key={avatar}
                          onClick={() => handleAvatarChange(avatar)}
                          className={`flex h-9 w-9 items-center justify-center rounded-full border text-lg transition ${
                            profile.avatar === avatar
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-white/70 bg-white/70 text-slate-700"
                          }`}
                        >
                          {avatar}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {colorOptions.map((color) => (
                        <button
                          key={color}
                          onClick={() => handleColorChange(color)}
                          className={`h-7 w-7 rounded-full border-2 transition ${
                            profile.color === color ? "border-slate-900" : "border-white/70"
                          }`}
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                  </>
                ) : null}
              </div>

              <div className="rounded-2xl border border-white/70 bg-white/70 p-4 shadow-sm">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-[0.25em] text-slate-500">
                  <span>Retro timer</span>
                  <span className="chip">{isTimerRunning ? "Running" : "Paused"}</span>
                </div>
                <div className={`mt-3 flex items-center justify-between ${isTimerRunning ? "animate-pulseGlow" : ""}`}>
                  <span className="text-3xl font-display text-slate-900">{timerDisplay}</span>
                  <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                    {Math.ceil(displayRemainingMs / 60000)} min
                  </span>
                </div>
                <div className="mt-3 h-2 w-full rounded-full bg-white/70">
                  <div
                    className="h-full rounded-full bg-slate-900 transition-all duration-700 ease-out"
                    style={{ width: `${progress * 100}%` }}
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  {[5, 10, 15].map((minutes) => (
                    <button
                      key={minutes}
                      onClick={() => setTimerDuration(minutes)}
                      disabled={!canControlTimer || isTimerRunning}
                      className={`rounded-full border px-3 py-1 font-semibold transition ${
                        timerState.durationMs === minutes * 60000
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-white/70 bg-white/80 text-slate-600"
                      } ${!canControlTimer || isTimerRunning ? "cursor-not-allowed opacity-60" : ""}`}
                    >
                      {minutes} min
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => {
                      if (canControlTimer) {
                        isTimerRunning ? stopTimer() : startTimer(profile.id, selfConnectionId);
                      }
                    }}
                    disabled={!canControlTimer}
                    className={`flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold uppercase tracking-[0.2em] ${
                      canControlTimer
                        ? "bg-slate-900 text-white"
                        : "cursor-not-allowed bg-slate-200 text-slate-500"
                    }`}
                  >
                    {isTimerRunning ? "Stop" : "Start"}
                  </button>
                  <button
                    onClick={() => {
                      if (canControlTimer) resetTimer();
                    }}
                    disabled={!canControlTimer}
                    className={`rounded-full px-3 py-2 text-xs font-semibold uppercase tracking-[0.2em] ${
                      canControlTimer
                        ? "border border-slate-900 bg-white/80 text-slate-900"
                        : "cursor-not-allowed border border-slate-200 bg-white/60 text-slate-400"
                    }`}
                  >
                    Reset
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        if (canControlTimer) toggleMusic();
                      }}
                      disabled={!canControlTimer}
                      className={`rounded-full px-3 py-1 font-semibold ${
                        timerState.musicOn
                          ? "bg-slate-900 text-white"
                          : "border border-slate-300 bg-white text-slate-600"
                      } ${!canControlTimer ? "cursor-not-allowed opacity-60" : ""}`}
                    >
                      {timerState.musicOn ? "Music on" : "Music off"}
                    </button>
                    <span className="text-[10px] uppercase text-slate-400">Shared</span>
                  </div>
                  <button
                    onClick={() => setIsMusicMuted((prev) => !prev)}
                    className="rounded-full border border-white/70 bg-white/70 px-3 py-1 text-xs font-semibold text-slate-600"
                  >
                    {isMusicMuted ? "Unmute for me" : "Mute for me"}
                  </button>
                </div>
                {!canControlTimer ? (
                  <p className="mt-2 text-[10px] uppercase tracking-[0.2em] text-slate-400">
                    Only admins can control the timer.
                  </p>
                ) : null}
              </div>

              <button
                onClick={handleCopy}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-glow transition hover:-translate-y-0.5"
              >
                Copy invite link
              </button>
              {copyStatus ? (
                <span className="text-xs font-medium text-slate-600">{copyStatus}</span>
              ) : null}
            </div>
          </div>
        </header>

        <section className="grid gap-6 lg:grid-cols-3">
          {categoryOrder.map((category) => {
            const meta = theme.categories[category];
            const noteList = notesByCategory[category];
            const isHighlighted = recentCategory === category;

            return (
              <div
                key={category}
                className={`glass-panel relative flex h-full flex-col gap-4 overflow-hidden bg-gradient-to-br ${meta.gradient} p-5 ${
                  isHighlighted ? "animate-pulseGlow" : ""
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-2xl font-display text-slate-900">{meta.title}</h2>
                      <p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-500">
                        {meta.subtitle}
                      </p>
                    </div>
                    <span className={`h-3 w-3 rounded-full ${meta.accent}`} />
                  </div>
                  <p className="text-sm text-slate-600">{meta.vibe}</p>
                </div>

                <div className="rounded-2xl border border-white/70 bg-white/75 p-3 text-xs text-slate-600">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold uppercase tracking-[0.2em] text-slate-400">
                      Prompt
                    </span>
                    <button
                      onClick={() => handlePromptShuffle(category)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                    >
                      Shuffle
                    </button>
                  </div>
                  <p className="mt-2 text-sm font-medium text-slate-700">{prompts[category]}</p>
                </div>

                <div className="flex flex-col gap-3">
                  {noteList.length ? (
                    noteList.map((note) => {
                      const author = note.authorId ? participantById.get(note.authorId) : undefined;
                      return (
                        <NoteCard
                          key={note.id}
                          note={note}
                          currentUserId={profile.id}
                          currentUserName={sanitizeName(profile.name) || "You"}
                          authorAvatar={author?.avatar ?? note.avatar}
                          authorColor={author?.color ?? note.color}
                          authorName={author?.name ?? note.author}
                          onVote={handleVote}
                          onToggleReaction={handleToggleReaction}
                          onUpdateText={handleUpdateText}
                          onUpdateActionDetails={handleUpdateActionDetails}
                          onToggleComplete={handleToggleComplete}
                        />
                      );
                    })
                  ) : (
                    <div className="rounded-2xl border border-dashed border-white/70 bg-white/60 p-4 text-sm text-slate-500">
                      {category === "action"
                        ? "No actions yet. Capture owners, keep them open, and carry the unfinished ones into the next retro."
                        : "No notes yet. Be the first to drop a spark."}
                    </div>
                  )}
                </div>

                <div className="mt-auto rounded-2xl border border-white/70 bg-white/80 p-4">
                  <textarea
                    value={drafts[category]}
                    onChange={(event) => handleDraftChange(category, event.target.value)}
                    placeholder={
                      category === "action"
                        ? "Name a concrete improvement. It starts assigned to you, and you can reassign it below."
                        : "Type a thought, a story, or a small win..."
                    }
                    className="min-h-[90px] w-full resize-none rounded-xl border border-white/60 bg-white/90 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  />

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-2">
                      {energyOptions.map((option) => (
                        <button
                          key={option.id}
                          onClick={() => handleEnergyChange(category, option.id)}
                          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                            energies[category] === option.id
                              ? option.tone
                              : "bg-white/70 text-slate-500"
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => handleAddNote(category)}
                      className="rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-white shadow-sm transition hover:-translate-y-0.5"
                    >
                      {meta.cta}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        <section className="glass-panel flex flex-col gap-3 p-6 text-sm text-slate-600">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-display text-slate-900">Closing ritual</h3>
            <div className="chip">Tip: Pick 1-2 seeds to ship this week</div>
          </div>
          <p>
            Rally around the highest energy notes, tag owners out loud, and celebrate a small win
            before you end the call.
          </p>
        </section>
      </div>
    </div>
  );
}

const NoteCard = memo(function NoteCard({
  note,
  currentUserId,
  currentUserName,
  authorAvatar,
  authorColor,
  authorName,
  onVote,
  onToggleReaction,
  onUpdateText,
  onUpdateActionDetails,
  onToggleComplete
}: {
  note: RetroNote;
  currentUserId: string;
  currentUserName: string;
  authorAvatar: string;
  authorColor: string;
  authorName: string;
  onVote: (noteId: string) => void;
  onToggleReaction: (noteId: string, sticker: string) => void;
  onUpdateText: (noteId: string, text: string) => void;
  onUpdateActionDetails: (
    noteId: string,
    payload: {
      ownerId?: string;
      ownerName?: string;
      actionStatus?: ActionStatus;
    }
  ) => void;
  onToggleComplete: (noteId: string) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState(note.text);
  const [showReactions, setShowReactions] = useState(false);
  const [isOwnerEditing, setIsOwnerEditing] = useState(false);
  const [ownerDraft, setOwnerDraft] = useState(note.ownerName || "");

  const energyTone =
    note.energy === "high"
      ? "bg-rose-300 text-rose-800"
      : note.energy === "low"
        ? "bg-slate-200 text-slate-700"
        : "bg-amber-200 text-amber-800";
  const energyLabel =
    energyOptions.find((option) => option.id === note.energy)?.label ?? note.energy;
  const isAction = note.category === "action";
  const voters = getVoters(note);
  const voteCount = voters.length;
  const hasVoted = currentUserId ? voters.includes(currentUserId) : false;
  const reactions = normalizeReactions(note);
  const reactionCounts = countReactions(reactions);
  const reactionEntries = Object.entries(reactionCounts).filter(([, count]) => count > 0);
  const userReactionSet = new Set(
    currentUserId
      ? Object.entries(reactions)
          .filter(([, users]) => users.includes(currentUserId))
          .map(([sticker]) => sticker)
      : []
  );
  const editedLabel = note.editedAt ? "Edited" : null;
  const actionStatus = isAction ? normalizeActionStatus(note) : null;
  const ownerName = note.ownerName?.trim() || "Unassigned";
  const ownerInputValue = isOwnerEditing ? ownerDraft : note.ownerName || "";
  const commitOwnerDraft = () => {
    const nextOwnerName = ownerDraft.trim();
    onUpdateActionDetails(note.id, {
      ownerName: nextOwnerName,
      ownerId: nextOwnerName === "" ? "" : nextOwnerName === currentUserName ? currentUserId : ""
    });
    setIsOwnerEditing(false);
  };

  return (
    <div className="note-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          {note.sticker && !isAction ? (
            <span className="text-lg" aria-hidden="true">
              {note.sticker}
            </span>
          ) : null}
          {isEditing ? (
            <textarea
              value={draftText}
              onChange={(event) => setDraftText(event.target.value)}
              className="min-h-[72px] w-full resize-none rounded-xl border border-white/60 bg-white/90 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
            />
          ) : (
            <p
              className={`text-sm leading-relaxed ${
                note.completed ? "text-slate-400 line-through" : "text-slate-800"
              }`}
            >
              {note.text}
            </p>
          )}
        </div>
        <div className="flex flex-col items-end gap-2">
          {!isAction ? (
            <button
              onClick={() => onVote(note.id)}
              className={`flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-semibold shadow-sm transition ${
                hasVoted
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-amber-100 bg-amber-50 text-amber-700"
              }`}
            >
              <VoteIcon />
              {hasVoted ? "Voted" : "Vote"}
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] ${
                  hasVoted ? "bg-white/20 text-white" : "bg-white/70 text-slate-700"
                }`}
              >
                {voteCount}
              </span>
            </button>
          ) : null}
          {!isAction ? (
            <button
              onClick={() => setShowReactions((prev) => !prev)}
              className="rounded-full border border-white/70 bg-white/80 px-2 py-1 text-xs font-semibold text-slate-600 shadow-sm"
            >
              {showReactions ? "Close reactions" : "Add reaction"}
            </button>
          ) : null}
          {isEditing ? (
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const trimmed = draftText.trim();
                  if (trimmed) {
                    onUpdateText(note.id, trimmed);
                    setIsEditing(false);
                  }
                }}
                className="rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white"
              >
                Save
              </button>
              <button
                onClick={() => {
                  setDraftText(note.text);
                  setIsEditing(false);
                }}
                className="rounded-full border border-slate-300 bg-white/80 px-3 py-1 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={() => {
                setDraftText(note.text);
                setIsEditing(true);
              }}
              className="rounded-full border border-slate-200 bg-white/80 px-3 py-1 text-xs font-semibold text-slate-600"
            >
              Edit
            </button>
          )}
        </div>
      </div>
      {!isAction && reactionEntries.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {reactionEntries.map(([sticker, count]) => {
            const isActive = userReactionSet.has(sticker);
            return (
              <button
                key={sticker}
                onClick={() => onToggleReaction(note.id, sticker)}
                className={`flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-semibold transition ${
                  isActive ? "border-slate-900 bg-slate-900 text-white" : "border-white/70 bg-white/80"
                }`}
              >
                <span className="text-sm">{sticker}</span>
                <span className="text-[10px] font-semibold">{count}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      {!isAction && showReactions ? (
        <div className="mt-2 grid grid-cols-6 gap-1 rounded-xl border border-white/70 bg-white/90 p-2 shadow-sm">
          {stickerOptions.map((sticker) => {
            const isActive = userReactionSet.has(sticker);
            return (
              <button
                key={sticker}
                onClick={() => {
                  onToggleReaction(note.id, sticker);
                  setShowReactions(false);
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-full border text-sm transition ${
                  isActive
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-white/70 bg-white/80 text-slate-700"
                }`}
              >
                {sticker}
              </button>
            );
          })}
        </div>
      ) : null}
      {isAction ? (
        <div className="mt-3 rounded-2xl border border-white/70 bg-white/70 p-3">
          <div className="flex flex-wrap items-center gap-2">
            {actionStatusOptions.map((option) => {
              const isActive = actionStatus === option.id;
              return (
                <button
                  key={option.id}
                  onClick={() => onUpdateActionDetails(note.id, { actionStatus: option.id })}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] ${
                    isActive
                      ? "bg-slate-900 text-white"
                      : "border border-white/70 bg-white/80 text-slate-600"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              value={ownerInputValue}
              onFocus={() => {
                setOwnerDraft(note.ownerName || "");
                setIsOwnerEditing(true);
              }}
              onChange={(event) => {
                setOwnerDraft(event.target.value);
                setIsOwnerEditing(true);
              }}
              onBlur={commitOwnerDraft}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitOwnerDraft();
                }
              }}
              placeholder="Owner"
              className="w-full rounded-xl border border-white/70 bg-white/90 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
            />
            <button
              onClick={() => {
                setOwnerDraft(currentUserName);
                setIsOwnerEditing(false);
                onUpdateActionDetails(note.id, {
                  ownerId: currentUserId,
                  ownerName: currentUserName
                });
              }}
              className="rounded-full border border-white/70 bg-white/90 px-3 py-2 text-xs font-semibold text-slate-700"
            >
              Assign to me
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="rounded-full bg-white/80 px-2.5 py-1 font-semibold text-slate-700">
              Owner: {ownerName}
            </span>
            {note.carriedFromBoardSlug ? (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 font-semibold text-amber-800">
                Carried from {note.carriedFromBoardTitle || note.carriedFromBoardSlug}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex items-center gap-2">
          <AvatarCircle avatar={authorAvatar} color={authorColor} name={authorName} size="sm" />
          <span className={`rounded-full px-2 py-0.5 font-semibold ${energyTone}`}>
            {energyLabel}
          </span>
          <span className="font-medium text-slate-600">{authorName}</span>
          {editedLabel ? <span className="text-[10px] uppercase">{editedLabel}</span> : null}
        </div>
        {note.category === "action" ? (
          <button
            onClick={() => onToggleComplete(note.id)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              actionStatus === "done"
                ? "bg-emerald-200 text-emerald-800"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {actionStatus === "done" ? "Planted" : "Mark planted"}
          </button>
        ) : null}
      </div>
    </div>
  );
});

function AvatarCircle({
  avatar,
  color,
  name,
  size = "xs"
}: {
  avatar: string;
  color: string;
  name: string;
  size?: "xs" | "sm" | "lg";
}) {
  const sizeClasses =
    size === "lg" ? "h-12 w-12 text-xl" : size === "sm" ? "h-7 w-7 text-xs" : "h-5 w-5 text-[10px]";
  const initials = initialsFromName(name || "Guest");

  return (
    <span
      className={`flex items-center justify-center rounded-full font-semibold text-white ${sizeClasses}`}
      style={{ backgroundColor: color || "#FCA54C" }}
      title={name}
    >
      {avatar || initials}
    </span>
  );
}

function VoteIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M12 3l1.8 4.3L18 9l-4.2 1.7L12 15l-1.8-4.3L6 9l4.2-1.7L12 3z" />
    </svg>
  );
}

function actionSortRank(note: RetroNote) {
  const status = normalizeActionStatus(note);
  if (status === "open") return 0;
  if (status === "in_progress") return 1;
  return 2;
}

function getVoters(note: RetroNote): string[] {
  if (Array.isArray(note.voters)) {
    return note.voters.filter(Boolean);
  }
  if (note.votes && typeof note.votes === "object") {
    return Object.keys(note.votes);
  }
  return [];
}

function normalizeReactions(note: RetroNote): Record<string, string[]> {
  if (!note.reactions || typeof note.reactions !== "object") {
    return {};
  }
  const entries = Object.entries(note.reactions).map(([sticker, users]) => {
    const list = Array.isArray(users) ? users.filter(Boolean) : [];
    return [sticker, Array.from(new Set(list))] as const;
  });
  return Object.fromEntries(entries);
}

function countReactions(reactions: Record<string, string[]>): Record<string, number> {
  return Object.entries(reactions).reduce<Record<string, number>>((acc, [sticker, users]) => {
    acc[sticker] = users.length;
    return acc;
  }, {});
}

function readLiveField<T>(
  source:
    | { get?: (key: string) => unknown }
    | Record<string, unknown>
    | null
    | undefined,
  key: string,
  fallback: T
) {
  if (!source) return fallback;
  const sourceWithGetter = source as { get?: (key: string) => unknown };
  if (typeof sourceWithGetter.get === "function") {
    const value = sourceWithGetter.get(key) as T | null | undefined;
    return value ?? fallback;
  }
  const record = source as Record<string, unknown>;
  const value = record[key] as T | null | undefined;
  return value ?? fallback;
}

function formatDuration(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
