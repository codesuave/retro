"use client";

import Link from "next/link";
import SideMission from "./game/SideMission";
import { TimerReadout, useTimerRunning } from "./TimerReadout";
import { useRetroAudio } from "@/lib/audio/use-retro-audio";
import JourneyBoard, { PrivateWriting, type JourneyBoardContext } from "./JourneyBoard";
import ReactionAtmosphere from "./ReactionAtmosphere";
import ReactionTheater from "./ReactionTheater";
import CardStamp from "./CardStamp";
import ColumnRevealSwitch from "./journey/ColumnRevealSwitch";
import { useRouter } from "next/navigation";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties
} from "react";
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
  retroThemes,
  positiveStickerOptions,
  dissatisfactionStickerOptions,
  reactionLabels,
  cardStampOptions,
  cardStampLabels,
  titleFromSlug,
  RetroCategory,
  RetroBoardSnapshot,
  RetroNote,
  Energy
} from "@/lib/retro";
import { RetroRoomProvider, useRetroRoom } from "@/lib/realtime-room";
import type { RoomBootstrap, RoomCommand, CrewMember } from "@/lib/realtime-model";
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
const emptyAdmins: string[] = [];

type RetroBoardProps = {
  slug: string;
  boardTitle: string;
  initialSnapshot: RetroBoardSnapshot | null;
  initialRoom: RoomBootstrap;
  sessionUser?: SessionUser | null;
};

type Participant = {
  id: string;
  name: string;
  avatar: string;
  color: string;
  isSelf?: boolean;
};

type ThemeAtmosphereElement = {
  kind: "orb" | "ribbon" | "spark" | "flame";
  style: CSSProperties;
};

type ThemeAtmosphereConfig = {
  base: string;
  veil: string;
  elements: ThemeAtmosphereElement[];
};


function atmosphereStyle(values: Record<string, string | number>): CSSProperties {
  return values as CSSProperties;
}

function orb(values: Record<string, string | number>): ThemeAtmosphereElement {
  return { kind: "orb", style: atmosphereStyle(values) };
}

function ribbon(values: Record<string, string | number>): ThemeAtmosphereElement {
  return { kind: "ribbon", style: atmosphereStyle(values) };
}

function spark(values: Record<string, string | number>): ThemeAtmosphereElement {
  return { kind: "spark", style: atmosphereStyle(values) };
}

function flame(values: Record<string, string | number>): ThemeAtmosphereElement {
  return { kind: "flame", style: atmosphereStyle(values) };
}

const themeAtmospheres: Record<string, ThemeAtmosphereConfig> = {
  garden: {
    base:
      "radial-gradient(circle at 16% 14%, rgba(255, 195, 75, 0.26), transparent 34%), radial-gradient(circle at 82% 10%, rgba(60, 195, 110, 0.22), transparent 38%)",
    veil:
      "radial-gradient(circle at 50% 80%, rgba(110, 210, 150, 0.14), transparent 48%), linear-gradient(180deg, rgba(255,252,235,0.18), rgba(235,255,245,0.08))",
    elements: [
      orb({ left: "-6%", top: "6%", "--size": "30rem", "--fill": "rgba(255, 195, 60, 0.36)", "--duration": "18s", "--delay": "-3s" }),
      orb({ right: "-6%", top: "4%", "--size": "26rem", "--fill": "rgba(50, 195, 110, 0.30)", "--duration": "22s", "--delay": "-10s" }),
      ribbon({ left: "10%", top: "52%", "--width": "40rem", "--height": "11rem", "--rotate": "-8deg", "--fill": "rgba(100, 210, 145, 0.22)", "--duration": "20s", "--delay": "-7s" }),
      spark({ left: "12%", top: "16%", "--size": "0.8rem", "--fill": "rgba(255, 235, 140, 0.88)", "--glow": "rgba(255, 220, 100, 0.76)", "--drift-x": "20px", "--duration": "12s", "--delay": "-2s" }),
      spark({ left: "68%", top: "28%", "--size": "0.85rem", "--fill": "rgba(180, 240, 180, 0.82)", "--glow": "rgba(140, 220, 140, 0.72)", "--drift-x": "-16px", "--duration": "14s", "--delay": "-9s" }),
      spark({ left: "42%", top: "70%", "--size": "0.7rem", "--fill": "rgba(255, 240, 160, 0.78)", "--glow": "rgba(255, 210, 100, 0.66)", "--drift-x": "14px", "--duration": "13s", "--delay": "-6s" })
    ]
  },
  voyage: {
    base:
      "radial-gradient(circle at 20% 18%, rgba(60, 200, 230, 0.24), transparent 34%), radial-gradient(circle at 80% 14%, rgba(80, 160, 255, 0.20), transparent 36%)",
    veil:
      "radial-gradient(circle at 50% 70%, rgba(100, 200, 240, 0.13), transparent 50%), linear-gradient(180deg, rgba(230,248,255,0.20), rgba(210,238,255,0.09))",
    elements: [
      ribbon({ left: "-6%", top: "14%", "--width": "48rem", "--height": "10rem", "--rotate": "-7deg", "--fill": "rgba(60, 200, 230, 0.24)", "--duration": "24s", "--delay": "-5s" }),
      ribbon({ right: "-8%", top: "30%", "--width": "42rem", "--height": "8rem", "--rotate": "10deg", "--fill": "rgba(70, 145, 250, 0.22)", "--duration": "21s", "--delay": "-13s" }),
      orb({ left: "6%", top: "58%", "--size": "24rem", "--fill": "rgba(80, 215, 230, 0.30)", "--duration": "18s", "--delay": "-2s" }),
      orb({ right: "8%", top: "56%", "--size": "20rem", "--fill": "rgba(90, 170, 255, 0.26)", "--duration": "20s", "--delay": "-11s" }),
      spark({ left: "72%", top: "20%", "--size": "0.8rem", "--fill": "rgba(200, 245, 255, 0.86)", "--glow": "rgba(130, 220, 255, 0.74)", "--drift-x": "18px", "--duration": "12s", "--delay": "-4s" }),
      spark({ left: "30%", top: "44%", "--size": "0.65rem", "--fill": "rgba(190, 235, 255, 0.78)", "--glow": "rgba(120, 210, 255, 0.66)", "--drift-x": "-14px", "--duration": "11s", "--delay": "-9s" })
    ]
  },
  campfire: {
    base:
      "radial-gradient(circle at 50% 110%, rgba(255, 130, 50, 0.28), transparent 40%), radial-gradient(circle at 18% 18%, rgba(255, 200, 110, 0.18), transparent 32%)",
    veil:
      "radial-gradient(circle at 50% 80%, rgba(255, 175, 90, 0.16), transparent 42%), linear-gradient(180deg, rgba(255,248,235,0.20), rgba(255,238,215,0.10))",
    elements: [
      flame({ left: "10%", bottom: "-4%", "--width": "18rem", "--height": "14rem", "--fill": "rgba(255, 165, 80, 0.38)", "--edge": "rgba(255, 90, 40, 0.44)", "--duration": "6.4s", "--delay": "-1s" }),
      flame({ left: "36%", bottom: "-7%", "--width": "24rem", "--height": "18rem", "--fill": "rgba(255, 185, 95, 0.42)", "--edge": "rgba(255, 105, 50, 0.48)", "--duration": "7.1s", "--delay": "-3.2s" }),
      flame({ right: "6%", bottom: "-5%", "--width": "16rem", "--height": "13rem", "--fill": "rgba(255, 158, 70, 0.34)", "--edge": "rgba(255, 85, 35, 0.40)", "--duration": "6.7s", "--delay": "-2.4s" }),
      orb({ left: "18%", top: "10%", "--size": "18rem", "--fill": "rgba(255, 200, 120, 0.24)", "--duration": "18s", "--delay": "-4s" }),
      spark({ left: "28%", top: "75%", "--size": "0.75rem", "--fill": "rgba(255, 220, 140, 0.92)", "--glow": "rgba(255, 165, 80, 0.80)", "--drift-x": "22px", "--duration": "9s", "--delay": "-1.2s" }),
      spark({ left: "56%", top: "70%", "--size": "0.9rem", "--fill": "rgba(255, 200, 110, 0.86)", "--glow": "rgba(255, 140, 60, 0.76)", "--drift-x": "-18px", "--duration": "8.5s", "--delay": "-4.8s" }),
      spark({ left: "74%", top: "78%", "--size": "0.65rem", "--fill": "rgba(255, 228, 158, 0.80)", "--glow": "rgba(255, 160, 75, 0.68)", "--drift-x": "16px", "--duration": "10s", "--delay": "-7s" })
    ]
  },
  studio: {
    base:
      "radial-gradient(circle at 16% 16%, rgba(255, 100, 165, 0.22), transparent 32%), radial-gradient(circle at 84% 14%, rgba(185, 110, 255, 0.20), transparent 34%)",
    veil:
      "radial-gradient(circle at 50% 72%, rgba(255, 145, 190, 0.13), transparent 46%), linear-gradient(140deg, rgba(255,242,252,0.20), rgba(245,230,255,0.12))",
    elements: [
      ribbon({ left: "-5%", top: "12%", "--width": "46rem", "--height": "11rem", "--rotate": "-5deg", "--fill": "rgba(255, 100, 165, 0.24)", "--duration": "23s", "--delay": "-4s" }),
      ribbon({ right: "-5%", top: "42%", "--width": "40rem", "--height": "9rem", "--rotate": "8deg", "--fill": "rgba(175, 110, 255, 0.20)", "--duration": "21s", "--delay": "-12s" }),
      orb({ left: "6%", top: "66%", "--size": "22rem", "--fill": "rgba(255, 140, 100, 0.26)", "--duration": "17s", "--delay": "-2s" }),
      orb({ right: "8%", top: "64%", "--size": "20rem", "--fill": "rgba(200, 140, 255, 0.28)", "--duration": "20s", "--delay": "-10s" }),
      spark({ left: "34%", top: "20%", "--size": "0.75rem", "--fill": "rgba(255, 230, 242, 0.88)", "--glow": "rgba(255, 140, 195, 0.74)", "--drift-x": "16px", "--duration": "12s", "--delay": "-5s" }),
      spark({ left: "72%", top: "58%", "--size": "0.85rem", "--fill": "rgba(240, 220, 255, 0.82)", "--glow": "rgba(175, 130, 255, 0.70)", "--drift-x": "-14px", "--duration": "13s", "--delay": "-9s" })
    ]
  },
  aurora: {
    base:
      "radial-gradient(circle at 14% 12%, rgba(50, 230, 160, 0.22), transparent 30%), radial-gradient(circle at 85% 12%, rgba(80, 200, 255, 0.20), transparent 32%)",
    veil:
      "radial-gradient(circle at 50% 30%, rgba(100, 240, 200, 0.14), transparent 42%), linear-gradient(180deg, rgba(235,255,248,0.20), rgba(225,245,255,0.12))",
    elements: [
      ribbon({ left: "-6%", top: "6%", "--width": "56rem", "--height": "13rem", "--rotate": "-6deg", "--fill": "rgba(50, 230, 155, 0.24)", "--duration": "26s", "--delay": "-6s" }),
      ribbon({ left: "15%", top: "16%", "--width": "50rem", "--height": "10rem", "--rotate": "6deg", "--fill": "rgba(70, 200, 255, 0.22)", "--duration": "23s", "--delay": "-12s" }),
      ribbon({ right: "-8%", top: "26%", "--width": "44rem", "--height": "9rem", "--rotate": "-12deg", "--fill": "rgba(120, 245, 210, 0.18)", "--duration": "21s", "--delay": "-4s" }),
      orb({ left: "4%", top: "60%", "--size": "22rem", "--fill": "rgba(60, 215, 185, 0.24)", "--duration": "19s", "--delay": "-8s" }),
      orb({ right: "6%", top: "64%", "--size": "18rem", "--fill": "rgba(90, 200, 255, 0.26)", "--duration": "18s", "--delay": "-3s" }),
      spark({ left: "48%", top: "10%", "--size": "0.85rem", "--fill": "rgba(200, 255, 240, 0.88)", "--glow": "rgba(100, 240, 200, 0.74)", "--drift-x": "18px", "--duration": "13s", "--delay": "-7s" })
    ]
  },
  desert: {
    base:
      "radial-gradient(circle at 80% 10%, rgba(255, 185, 70, 0.28), transparent 36%), radial-gradient(circle at 20% 70%, rgba(255, 148, 80, 0.20), transparent 34%)",
    veil:
      "radial-gradient(circle at 50% 85%, rgba(255, 195, 120, 0.15), transparent 40%), linear-gradient(180deg, rgba(255,248,232,0.22), rgba(248,232,205,0.12))",
    elements: [
      orb({ right: "-4%", top: "0%", "--size": "26rem", "--fill": "rgba(255, 195, 90, 0.34)", "--duration": "22s", "--delay": "-4s" }),
      ribbon({ left: "-6%", top: "58%", "--width": "52rem", "--height": "9rem", "--rotate": "-3deg", "--fill": "rgba(220, 165, 90, 0.22)", "--duration": "24s", "--delay": "-10s" }),
      ribbon({ right: "-8%", top: "74%", "--width": "48rem", "--height": "8rem", "--rotate": "4deg", "--fill": "rgba(240, 158, 85, 0.18)", "--duration": "22s", "--delay": "-14s" }),
      orb({ left: "6%", top: "22%", "--size": "18rem", "--fill": "rgba(255, 168, 100, 0.26)", "--duration": "18s", "--delay": "-7s" }),
      spark({ left: "22%", top: "54%", "--size": "0.75rem", "--fill": "rgba(255, 238, 185, 0.78)", "--glow": "rgba(255, 205, 130, 0.62)", "--drift-x": "18px", "--duration": "14s", "--delay": "-5s" }),
      spark({ left: "64%", top: "48%", "--size": "0.65rem", "--fill": "rgba(255, 228, 165, 0.72)", "--glow": "rgba(240, 175, 105, 0.56)", "--drift-x": "-16px", "--duration": "13s", "--delay": "-11s" })
    ]
  },
  nocturne: {
    base:
      "radial-gradient(circle at 12% 16%, rgba(95, 110, 245, 0.22), transparent 32%), radial-gradient(circle at 86% 10%, rgba(165, 95, 255, 0.20), transparent 34%)",
    veil:
      "radial-gradient(circle at 50% 32%, rgba(120, 135, 250, 0.14), transparent 44%), linear-gradient(145deg, rgba(235,237,255,0.20), rgba(225,218,252,0.12))",
    elements: [
      ribbon({ left: "-8%", top: "12%", "--width": "46rem", "--height": "9rem", "--rotate": "-9deg", "--fill": "rgba(95, 110, 245, 0.24)", "--duration": "24s", "--delay": "-6s" }),
      ribbon({ right: "-6%", top: "40%", "--width": "40rem", "--height": "8rem", "--rotate": "8deg", "--fill": "rgba(155, 95, 245, 0.20)", "--duration": "21s", "--delay": "-12s" }),
      orb({ left: "10%", top: "62%", "--size": "20rem", "--fill": "rgba(90, 108, 238, 0.28)", "--duration": "18s", "--delay": "-8s" }),
      orb({ right: "8%", top: "66%", "--size": "22rem", "--fill": "rgba(150, 105, 255, 0.26)", "--duration": "20s", "--delay": "-2s" }),
      spark({ left: "34%", top: "14%", "--size": "0.75rem", "--fill": "rgba(255, 238, 180, 0.86)", "--glow": "rgba(255, 210, 110, 0.72)", "--drift-x": "14px", "--duration": "12s", "--delay": "-3s" }),
      spark({ left: "70%", top: "24%", "--size": "0.85rem", "--fill": "rgba(235, 220, 255, 0.80)", "--glow": "rgba(185, 148, 255, 0.66)", "--drift-x": "-12px", "--duration": "11s", "--delay": "-9s" }),
      spark({ left: "58%", top: "74%", "--size": "0.7rem", "--fill": "rgba(255, 235, 190, 0.72)", "--glow": "rgba(255, 205, 120, 0.58)", "--drift-x": "16px", "--duration": "13s", "--delay": "-12s" })
    ]
  }
};

function stageThemeStyle(scene: ThemeAtmosphereConfig): CSSProperties {
  return { backgroundImage: `${scene.base}, ${scene.veil}`, backgroundBlendMode: "screen, normal" } as CSSProperties;
}

export default function RetroBoard({
  slug,
  boardTitle,
  initialSnapshot,
  initialRoom,
  sessionUser
}: RetroBoardProps) {
  const [profile, setProfile] = useState<UserProfile>(() => {
    return { id: sessionUser?.id ?? "server", name: sessionUser?.name ?? "", nameLocked: false, avatar: avatarOptions[0], color: colorOptions[0] };
  });
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const loaded = loadProfile(slug);
      const next = sessionUser ? { ...loaded, id: sessionUser.id, name: loaded.id === sessionUser.id ? loaded.name || sessionUser.name : sessionUser.name } : loaded;
      saveProfile(next, slug);
      setProfile(next);
    });
    return () => cancelAnimationFrame(frame);
  }, [slug, sessionUser]);
  const normalizedSnapshot = useMemo(
    () => normalizeSnapshot(initialSnapshot, sessionUser?.id ?? profile.id),
    [initialSnapshot, profile.id, sessionUser?.id]
  );
  const [initialThemeId] = useState(() => normalizedSnapshot.themeId || pickRandomThemeId());

  return (
    <RetroRoomProvider slug={slug} initial={initialRoom} profile={profile}>
      <RetroBoardSwitch
        slug={slug}
        boardTitle={boardTitle}
        initialSnapshot={normalizedSnapshot}
        profile={profile}
        setProfile={setProfile}
        initialThemeId={initialThemeId}
        sessionUser={sessionUser ?? null}
      />
    </RetroRoomProvider>
  );
}

function RetroBoardSwitch(props: React.ComponentProps<typeof RetroBoardContent>) {
  return <RetroBoardContent {...props} />;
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
  const room = useRetroRoom();
  const { state, mode, dispatch, updatePresence: updateMyPresence, members, selfConnectionId } = room;
  const notes = state?.notes ?? null;
  const rawTimer = state?.timer ?? null;
  const isTimerRunning = useTimerRunning(rawTimer);
  const timerState = useMemo(() => mode === "managed" && rawTimer?.running && !isTimerRunning
    ? { ...rawTimer, running: false, remainingMs: 0, lastTickAt: null }
    : rawTimer, [mode, rawTimer, isTimerRunning]);
  const access = state?.access ?? null;
  const titleValue = state?.title ?? null;
  const themeId = state?.themeId ?? initialThemeId;
  const previousTheme = useRef(themeId);
  useLayoutEffect(() => {
    if (previousTheme.current === themeId) return;
    previousTheme.current = themeId;
    document.documentElement.classList.add("theme-switching");
    void document.documentElement.offsetHeight;
    const frame = requestAnimationFrame(() => document.documentElement.classList.remove("theme-switching"));
    return () => { cancelAnimationFrame(frame); document.documentElement.classList.remove("theme-switching"); };
  }, [themeId]);
  const settings = state?.settings ?? null;
  const storedCrew = state?.crew ?? null;
  const self = useMemo(() => members.find(member => member.connectionId === selfConnectionId) ?? null, [members, selfConnectionId]);
  const others = useMemo(() => members.filter(member => member.connectionId !== selfConnectionId), [members, selfConnectionId]);
  const authorId = access?.authorId ?? "";
  const admins = access?.admins ?? emptyAdmins;
  const isAuthor = authorId === profile.id;
  const isAdmin = isAuthor || admins.includes(profile.id);
  const canControlTimer = true;
  const canManageBoard = isAdmin || sessionUser?.activeGroup?.role === "admin";
  const canChangeTheme = true;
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
    well: "A win worth celebrating together.",
    didnt: "Something that made the work harder.",
    action: "One small improvement to try next."
  });
  const [copyStatus, setCopyStatus] = useState("");
  const [recentCategory, setRecentCategory] = useState<RetroCategory | null>(null);
  const highlightTimer = useRef<number | null>(null);
  const addingCategories = useRef(new Set<RetroCategory>());
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showAccess, setShowAccess] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [boardStatus, setBoardStatus] = useState("");
  const [archiveStatus, setArchiveStatus] = useState("");
  const [titleDraft, setTitleDraft] = useState(() => boardTitle || titleFromSlug(slug));
  const [isTitleEditing, setIsTitleEditing] = useState(false);
  const titleSyncTimer = useRef<number | null>(null);
  const snapshotSyncTimer = useRef<number | null>(null);
  const lastSyncedTitle = useRef<string | null>(null);
  const lastArchivedFingerprint = useRef<string>(JSON.stringify(initialSnapshot));
  const [isDeletingBoard, setIsDeletingBoard] = useState(false);
  const [isMusicMuted, setIsMusicMuted] = useState(false);
  const { ensureAudioContext, startAmbient, stopAmbient, playJazzPreview, playTing, playbackStatus } = useRetroAudio();
  const prevRemainingRef = useRef<number | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    updateMyPresence(profile);
  }, [profile, updateMyPresence]);

  const storageReady = storedCrew !== null;
  const publishedProfile = useRef("");
  useEffect(() => {
    if (!storageReady || !profile.id || !profile.name) return;
    const signature = JSON.stringify([profile.id, profile.name, profile.avatar, profile.color]);
    if (publishedProfile.current === signature) return;
    const existing = storedCrew?.[profile.id];
    publishedProfile.current = signature;
    if (existing?.name === profile.name && existing.avatar === profile.avatar && existing.color === profile.color) return;
    void dispatch({type:"crew.set",profile:{userId:profile.id,name:profile.name,avatar:profile.avatar,color:profile.color}}).catch(() => { if (publishedProfile.current === signature) publishedProfile.current = ""; });
  }, [storageReady, storedCrew, profile, dispatch]);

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
  const otherParticipants = useMemo(
    () => participants.filter((entry) => entry.id !== authorId),
    [participants, authorId]
  );

  // All crew who have ever been in the room, merged with live online status
  const onlineIds = useMemo(() => new Set(participants.map((p) => p.id)), [participants]);
  const allCrew = useMemo(() => {
    const entries: Array<Omit<CrewMember,"userId"> & { id: string; online: boolean; isSelf: boolean }> = [];
    // Start with stored crew (persistent)
    for (const [id, member] of Object.entries(storedCrew ?? {})) {
      const live = participantById.get(id);
      entries.push({
        id,
        name: live?.name ?? member.name,
        avatar: live?.avatar ?? member.avatar,
        color: live?.color ?? member.color,
        online: onlineIds.has(id),
        isSelf: id === profile.id
      });
    }
    // Also include live participants not yet persisted (race condition on first join)
    for (const p of participants) {
      if (!storedCrew?.[p.id]) {
        entries.push({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, online: true, isSelf: p.isSelf ?? false });
      }
    }
    // Self first, then online, then offline alphabetically
    return entries.sort((a, b) => {
      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [storedCrew, participants, participantById, onlineIds, profile.id]);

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

  const send = useCallback((command: RoomCommand) => {
    void dispatch(command).catch(() => {});
  }, [dispatch]);
  const updateTitle = (value: string) => dispatch({type:"title.set",value});
  const updateTheme = (themeId: string) => dispatch({type:"theme.set",themeId});
  const startTimer = () => send({type:"timer.start"});
  const stopTimer = () => send({type:"timer.pause"});
  const resetTimer = () => send({type:"timer.reset"});
  const setTimerDuration = (minutes: number) => send({type:"timer.duration",minutes});
  const toggleMusic = useCallback(() => send({type:"timer.music",enabled:!timerState?.musicOn}),[send,timerState?.musicOn]);
  const toggleSortByVotes = () => send({type:"sort.set",enabled:!sortByVotes});
  const handleVote = useCallback((noteId: string) => {
    const note = notes?.find(note=>note.id===noteId);
    if(note) send({type:"note.vote",noteId,enabled:!getVoters(note).includes(profile.id)});
  },[notes,profile.id,send]);
  const handleToggleReaction = useCallback((noteId: string,sticker: string) => {
    const note = notes?.find(note=>note.id===noteId);
    if(note) send({type:"note.reaction",noteId,sticker,enabled:!normalizeReactions(note)[sticker]?.includes(profile.id)});
  },[notes,profile.id,send]);
  const handleUpdateText = useCallback((noteId: string,text: string,expectedText:string) => dispatch({type:"note.text",noteId,text,expectedText}),[dispatch]);
  const handleToggleComplete = useCallback((noteId: string) => {
    const note=notes?.find(note=>note.id===noteId);
    if(note) send({type:"note.action",noteId,details:{actionStatus:normalizeActionStatus(note)==="done"?"open":"done"}});
  },[notes,send]);
  const handleUpdateActionDetails = useCallback((noteId: string, details: Extract<RoomCommand,{type:"note.action"}>["details"]) => dispatch({type:"note.action",noteId,details}),[dispatch]);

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
    if (mode === "managed") {
      try { await dispatch({type:"admin.set",userId:targetUserId,enabled:!isCurrentlyAdmin}); }
      catch { setAccessError("Could not update board admin access. Try again."); }
      return;
    }
    await dispatch({type:"admin.set",userId:targetUserId,enabled:!isCurrentlyAdmin});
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
      await dispatch({type:"admin.set",userId:targetUserId,enabled:isCurrentlyAdmin});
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

  const handleAddNote = async (category: RetroCategory) => {
    const text = drafts[category].trim();
    if (!text || addingCategories.current.has(category)) return;
    addingCategories.current.add(category);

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

    try { await dispatch({type:"note.add",note}); } catch { return; } finally { addingCategories.current.delete(category); }
    setDrafts((prev) => ({ ...prev, [category]: prev[category].trim() === text ? "" : prev[category] }));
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

  const handleSharedMusicToggle = useCallback(() => {
    if (!canControlTimer) return;
    void ensureAudioContext().then(() => {
      if (!timerState?.musicOn && !isMusicMuted) {
        void playJazzPreview();
        if (timerState?.running) {
          void startAmbient();
        }
      }
    });
    toggleMusic();
  }, [
    canControlTimer,
    ensureAudioContext,
    isMusicMuted,
    playJazzPreview,
    startAmbient,
    timerState?.musicOn,
    timerState?.running,
    toggleMusic
  ]);

  const handleLocalMuteToggle = useCallback(() => {
    const nextMuted = !isMusicMuted;
    if (!nextMuted && timerState?.musicOn && timerState?.running) {
      void ensureAudioContext().then(() => {
        void startAmbient();
      });
    }
    setIsMusicMuted(nextMuted);
  }, [ensureAudioContext, isMusicMuted, startAmbient, timerState?.musicOn, timerState?.running]);

  const shouldPlayMusic = Boolean(timerState?.running && timerState?.musicOn && !isMusicMuted);
  const remainingMs = timerState?.remainingMs ?? null;

  useEffect(() => {
    if (titleValue == null || isTitleEditing) return;
    setTitleDraft(titleValue);
  }, [isTitleEditing, titleValue]);

  useEffect(() => {
    if (!showThemeMenu) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node)) {
        setShowThemeMenu(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowThemeMenu(false);
        themeMenuRef.current?.querySelector<HTMLButtonElement>('button[aria-controls="retro-theme-options"]')?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showThemeMenu]);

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
    if (mode !== "legacy" || !canManageBoard || titleValue == null) return;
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
  }, [mode, canManageBoard, slug, titleValue]);

  useEffect(() => {
    if (mode !== "legacy" || !notes) return;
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
  }, [mode, archiveFingerprint, archiveSnapshot, notes, slug]);

  useEffect(() => {
    return () => {
      stopAmbient();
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

  const safeTitleValue = titleValue ?? "";
  const displayedBoardTitle = safeTitleValue.trim() || boardTitle || titleFromSlug(slug);
  const normalizedTitleDraft = titleDraft.trim().slice(0, 60);
  const canSaveTitle =
    canManageBoard &&
    normalizedTitleDraft.length > 0 &&
    normalizedTitleDraft !== safeTitleValue;

  const handleThemeChange = async (nextThemeId: string) => {
    if (!canChangeTheme || nextThemeId === theme.id) return;
    try { await updateTheme(nextThemeId); } catch { return; }
    setShowThemeMenu(false);
    themeMenuRef.current?.querySelector<HTMLButtonElement>('button[aria-controls="retro-theme-options"]')?.focus();
    setBoardStatus("Theme updated");
    window.setTimeout(() => setBoardStatus(""), 1800);
  };

  const handleTitleSubmit = async () => {
    if (!canManageBoard) return;
    const nextTitle = normalizedTitleDraft || displayedBoardTitle;
    try { await updateTitle(nextTitle); } catch { return; }
    setTitleDraft(nextTitle);
    setIsTitleEditing(false);
  };

  if (!notes || !timerState || titleValue == null) {
    return (
      <div className="flex min-h-screen items-center justify-center px-6">
        <div className="glass-panel w-full max-w-md p-6 text-center">
          <p className="text-sm text-slate-600">Blooming your board...</p>
          {room.error ? <p role="alert" className="mt-3 text-sm text-rose-700">{room.error}</p> : null}
        </div>
      </div>
    );
  }

  const themeScene = themeAtmospheres[theme.id] ?? themeAtmospheres.garden;

  return (
    <div
      className="retro-board-stage relative isolate min-h-screen overflow-hidden px-4 py-6 sm:px-6 sm:py-8 lg:py-10"
      style={stageThemeStyle(themeScene)}
    >
      <ThemeAtmosphere themeId={theme.id} />
      <ReactionTheater notes={notes} />
      <div className="relative z-10 mx-auto flex max-w-[96rem] flex-col gap-6 sm:gap-8">
        <header className="glass-panel relative z-30 overflow-visible p-4 sm:p-5">
          <div className="space-y-4">
            <Link href="/" className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-500">
              Retro Bloom
            </Link>
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <h1 className="min-w-0 basis-full break-words text-xl font-display text-slate-900 sm:flex-1 sm:basis-auto sm:text-3xl">
                {displayedBoardTitle}
              </h1>
              <span className="chip">Board code: {slug}</span>
              <span className="chip">Theme: {theme.name}</span>
              <span className="chip presence-chip"><span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${onlineIds.size ? "bg-emerald-500" : "bg-slate-400"}`} />{onlineIds.size} live now</span>
            </div>
            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              <span className="chip">{boardStats.noteCount} notes</span>
              <span className="chip">{boardStats.openActionCount} open actions</span>
              <span className="chip">{boardStats.completedActionCount} planted</span>
              {boardStats.carriedActionCount ? (
                <span className="chip">{boardStats.carriedActionCount} carried over</span>
              ) : null}
              <span className="chip" role="status">{room.pending ? `Saving ${room.pending} change${room.pending === 1 ? "" : "s"}…` : room.status === "live" ? "Live" : room.status === "connecting" ? "Connecting…" : "Reconnecting · saved state refreshes automatically"}</span>
              {room.error ? <span role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{room.error}</span> : null}
              {boardStatus ? <span className="chip">{boardStatus}</span> : null}
              {archiveStatus ? <span className="chip">{archiveStatus}</span> : null}
            </div>
          </div>

          <details className="session-tools">
            <summary className="session-tools-trigger">
              <span><span className="block font-semibold text-slate-800">Session tools</span><span className="block text-xs text-slate-500">Participants, timer and board settings</span></span>
              <span className="session-tools-preview"><TimerReadout timer={timerState} className="tabular-nums" /><span className="text-xs text-slate-500">{isTimerRunning ? "Running" : "Paused"}</span><span aria-hidden="true" className="session-tools-disclosure"><svg className="session-tools-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="m8 5 7 7-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></span></span>
            </summary>
          <div className="session-tools-content grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(16rem,0.92fr)] xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.98fr)_17rem]">
          <div className="rounded-3xl border border-white/70 bg-white/60 p-3 shadow-sm lg:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-display text-slate-900">Participants</h3>
                <p className="mt-1 text-xs text-slate-500">{onlineIds.size} online · {allCrew.length} saved members</p>
              </div>
              <span className="chip">{onlineIds.size} online</span>
            </div>
            <div className="crew-list mt-3 flex flex-wrap gap-2 overflow-y-auto pb-1">
              {allCrew.length ? (
                allCrew.map((entry) => (
                  <div
                    key={entry.id}
                    title={entry.online ? "Online now" : "Saved member · currently offline"}
                    className={`flex min-w-0 max-w-full items-center gap-2 rounded-full border px-3 py-1.5 ${
                      entry.online
                        ? "border-white/70 bg-white/75"
                        : "border-slate-200/70 bg-white/70"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="relative">
                        <AvatarCircle
                          avatar={entry.avatar}
                          color={entry.color}
                          name={entry.name}
                          size="sm"
                        />
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white ${
                            entry.online ? "bg-emerald-400" : "bg-slate-300"
                          }`}
                        />
                      </span>
                      <span className="truncate text-sm font-semibold text-slate-800">
                        {entry.name}
                        {entry.isSelf ? " (you)" : ""}
                      </span>
                    </span>
                    <span className="text-[10px] uppercase tracking-[0.2em] text-slate-400">
                      {entry.id === authorId ? "Creator" : admins.includes(entry.id) ? "Admin" : ""}
                    </span>
                  </div>
                ))
              ) : (
                <div className="rounded-2xl border border-dashed border-white/70 bg-white/65 p-3 text-sm text-slate-500">
                  No crew yet. Add your name to show up here.
                </div>
              )}
            </div>
          </div>

          <div className="rounded-3xl border border-white/70 bg-white/60 p-2.5 shadow-sm lg:col-start-2 lg:row-start-2 lg:self-start xl:col-start-3 xl:row-start-1">
            <label className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-500">
              Your profile
            </label>
            <div className="mt-2 flex items-center gap-2">
              <AvatarCircle
                avatar={profile.avatar}
                color={profile.color}
                name={profile.name || "Guest"}
                size="sm"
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
                  className={`w-full rounded-xl border border-white/70 bg-white/80 px-3 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200 ${
                    profile.nameLocked ? "cursor-not-allowed opacity-70" : ""
                  }`}
                  placeholder="Add your name to join"
                />
              </div>
            </div>
            {profile.nameLocked ? (
              <p className="mt-1.5 text-[11px] font-medium text-slate-500">Name locked for this board.</p>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                onClick={() => setShowAvatarPicker((prev) => !prev)}
                aria-expanded={showAvatarPicker}
                aria-controls="avatar-tools"
                className="rounded-full border border-white/70 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-slate-600"
              >
                {showAvatarPicker ? "Hide avatar tools" : "Customize avatar"}
              </button>
            </div>
            {showAvatarPicker ? (
              <div id="avatar-tools" className="retro-panel-enter">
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
              </div>
            ) : null}
          </div>

          <div className="space-y-3 lg:col-start-1 lg:row-start-2 xl:col-start-2 xl:row-start-1 xl:self-start">
            <div className="rounded-3xl border border-white/70 bg-white/60 p-2.5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">
                <span>Retro timer</span>
                <div className="flex items-center gap-2">
                  <span className="chip">{isTimerRunning ? "Running" : "Paused"}</span>
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-700">
                    Crew preview
                  </span>
                </div>
              </div>
              <div
                className={`timer-face mt-2 flex flex-wrap items-center justify-between gap-2 ${isTimerRunning ? "timer-face-running" : ""}`}
              >
                <TimerReadout timer={timerState} className="text-2xl font-display text-slate-900" />
                <div className="flex items-center gap-2">
                  <TimerReadout timer={timerState} variant="minutes" className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500" />
                  <button
                    onClick={handleSharedMusicToggle}
                    disabled={!canControlTimer}
                    title={timerState.musicOn ? "Turn shared music off" : "Turn shared music on"}
                    className={`flex h-8 w-8 items-center justify-center rounded-full border transition ${
                      timerState.musicOn
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-white/70 bg-white/85 text-slate-600"
                    } ${!canControlTimer ? "cursor-not-allowed opacity-60" : ""}`}
                  >
                    <span className="sr-only">
                      {timerState.musicOn ? "Music on" : "Music off"}
                    </span>
                    <MusicIcon className="h-4 w-4" />
                  </button>
                  <button
                    onClick={handleLocalMuteToggle}
                    title={isMusicMuted ? "Unmute timer music for me" : "Mute timer music for me"}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/70 bg-white/85 text-slate-600 transition"
                  >
                    <span className="sr-only">
                      {isMusicMuted ? "Unmute for me" : "Mute for me"}
                    </span>
                    {isMusicMuted ? <SpeakerOffIcon className="h-4 w-4" /> : <SpeakerOnIcon className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              {playbackStatus === "loading" ? <p role="status" className="mt-2 text-xs text-slate-500">Loading music…</p> : null}
              {playbackStatus === "blocked" || playbackStatus === "error" ? <button type="button" className="mt-2 text-xs font-semibold text-slate-600 underline underline-offset-2" onClick={() => void startAmbient()}>{playbackStatus === "blocked" ? "Enable music playback" : "Retry music playback"}</button> : null}
              <div className="mt-2 h-2 w-full rounded-full bg-white/70">
                <TimerReadout timer={timerState} variant="progress" className="h-full rounded-full bg-slate-900 transition-[width] duration-200 ease-linear" />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                {[5, 10, 15].map((minutes) => (
                  <button
                    key={minutes}
                    onClick={() => setTimerDuration(minutes)}
                    disabled={!canControlTimer || isTimerRunning}
                    className={`rounded-full border px-2.5 py-1 font-semibold transition ${
                      timerState.durationMs === minutes * 60000
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-white/70 bg-white/80 text-slate-600"
                    } ${!canControlTimer || isTimerRunning ? "cursor-not-allowed opacity-60" : ""}`}
                  >
                    {minutes} min
                  </button>
                ))}
                <button
                  onClick={() => {
                    if (canControlTimer) {
                      if (!isTimerRunning && timerState.musicOn && !isMusicMuted) {
                        void ensureAudioContext();
                      }
                      isTimerRunning ? stopTimer() : startTimer();
                    }
                  }}
                  disabled={!canControlTimer}
                  className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] ${
                    canControlTimer
                      ? "bg-slate-900 text-white"
                      : "cursor-not-allowed bg-slate-200 text-slate-500"
                  }`}
                >
                  {isTimerRunning ? <PauseIcon className="h-3.5 w-3.5" /> : <PlayIcon className="h-3.5 w-3.5" />}
                  {isTimerRunning ? "Pause" : "Start"}
                </button>
                <button
                  onClick={() => {
                    if (canControlTimer) resetTimer();
                  }}
                  disabled={!canControlTimer}
                    className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] ${
                      canControlTimer
                        ? "border border-slate-900 bg-white/80 text-slate-900"
                        : "cursor-not-allowed border border-slate-200 bg-white/60 text-slate-400"
                  }`}
                >
                  <span className="mr-1 inline-flex align-middle">
                    <ResetIcon className="h-3.5 w-3.5" />
                  </span>
                  Reset
                </button>
                <span className="rounded-full border border-white/70 bg-white/75 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                  Shared soundtrack
                </span>
              </div>
            </div>

            <div className="rounded-3xl border border-white/70 bg-white/60 p-2.5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-display text-slate-900">Board controls</h3>
                </div>
                <span className="chip">{canManageBoard ? "Crew + admin" : "Crew"}</span>
              </div>
              <div className="mt-2 space-y-2.5">
                <div className="rounded-2xl border border-white/70 bg-white/75 p-2.5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <button
                      onClick={handleCopy}
                      className="rounded-full border border-white/70 bg-white/90 px-3 py-1 text-xs font-semibold text-slate-700 sm:w-auto"
                    >
                      Copy invite
                    </button>
                    <span className="rounded-full border border-white/70 bg-white/80 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      {slug}
                    </span>
                    {copyStatus ? (
                      <span className="text-[11px] font-medium text-slate-600">{copyStatus}</span>
                    ) : null}
                  </div>
                  <div className="relative mt-2" ref={themeMenuRef}>
                    <button
                      type="button"
                      onClick={() => setShowThemeMenu((prev) => !prev)}
                      className="flex w-full items-center gap-3 rounded-2xl border border-white/70 bg-white/90 px-3 py-2 text-left transition hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-200"
                      aria-haspopup="listbox"
                      aria-expanded={showThemeMenu}
                      aria-controls="retro-theme-options"
                      onKeyDown={(event) => {
                        if (event.key !== "ArrowDown") return;
                        event.preventDefault();
                        setShowThemeMenu(true);
                        requestAnimationFrame(() => themeMenuRef.current?.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]')?.focus());
                      }}
                    >
                      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full border border-white/70 bg-white/85 text-slate-500">
                        <PaletteIcon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                          Theme
                        </span>
                        <span className="block text-sm font-semibold leading-snug text-slate-800">{theme.name}</span>
                      </span>
                      <ChevronDownIcon
                        className={`h-4 w-4 flex-none text-slate-400 transition-transform ${
                          showThemeMenu ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                      <div id="retro-theme-options" data-open={showThemeMenu} aria-hidden={!showThemeMenu} className="retro-popover absolute left-0 right-0 z-30 mt-2 rounded-2xl border border-white/80 bg-white/95 p-1.5 shadow-xl backdrop-blur">
                        <div role="listbox" aria-label="Choose theme" className="max-h-72 overflow-y-auto" onKeyDown={(event) => {
                          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
                          event.preventDefault();
                          const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
                          const current = options.indexOf(document.activeElement as HTMLButtonElement);
                          const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : (current + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
                          options[next]?.focus();
                        }}>
                          {retroThemes.map((themeOption) => {
                            const isActive = themeOption.id === theme.id;
                            return (
                              <button
                                key={themeOption.id}
                                type="button"
                                onClick={() => handleThemeChange(themeOption.id)}
                                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                                  isActive
                                    ? "bg-slate-900 text-white"
                                    : "text-slate-700 hover:bg-slate-100/90"
                                }`}
                                role="option"
                                aria-selected={isActive}
                              >
                                <span
                                  className={`flex h-8 w-8 flex-none items-center justify-center rounded-full border ${
                                    isActive
                                      ? "border-white/20 bg-white/10 text-white"
                                      : "border-white/70 bg-white/80 text-slate-500"
                                  }`}
                                >
                                  {isActive ? <CheckIcon className="h-4 w-4" /> : <PaletteIcon className="h-4 w-4" />}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-sm font-semibold leading-snug">{themeOption.name}</span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                  </div>
                </div>
                {canManageBoard ? (
                  <div className="rounded-2xl border border-white/70 bg-white/75 p-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-500">
                      Admin only
                    </div>
                    <div className="mt-2.5 space-y-2.5">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                          Board rename
                        </label>
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            handleTitleSubmit();
                          }}
                          className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center"
                        >
                          <input
                            value={titleDraft}
                            onFocus={() => setIsTitleEditing(true)}
                            onChange={(event) => setTitleDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") {
                                setTitleDraft(safeTitleValue || displayedBoardTitle);
                                setIsTitleEditing(false);
                              }
                            }}
                            className="min-w-0 flex-1 rounded-xl border border-white/70 bg-white/90 px-3 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                            placeholder="Give this retro a name"
                          />
                          <button
                            type="submit"
                            disabled={!canSaveTitle}
                            className={`rounded-full px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em] ${
                              canSaveTitle
                                ? "bg-slate-900 text-white"
                                : "cursor-not-allowed border border-slate-200 bg-white/80 text-slate-400"
                            }`}
                          >
                            Save
                          </button>
                        </form>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => toggleSortByVotes()}
                            aria-pressed={sortByVotes}
                          className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                            sortByVotes
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-white/70 bg-white/80 text-slate-600"
                          }`}
                        >
                          {sortByVotes ? "Sorted by votes" : "Sort by votes"}
                        </button>
                        {isAuthor ? (
                          <button
                            onClick={() => setShowAccess((prev) => !prev)}
                            aria-expanded={showAccess}
                            aria-controls="board-admin-access"
                            className="rounded-full border border-white/70 bg-white/80 px-3 py-1 text-xs font-semibold text-slate-600"
                          >
                            {showAccess ? "Hide access" : "Manage access"}
                          </button>
                        ) : null}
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
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Board admins can rename the board, manage access, and delete the board.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
          </details>

          {isAuthor && showAccess ? (
            <div id="board-admin-access" className="rounded-3xl border border-white/70 bg-white/70 p-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-display text-slate-900">Admin access</h3>
              </div>
              <span className="chip">{otherParticipants.length} available</span>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {otherParticipants.map((entry) => {
                const isAdminEntry = admins.includes(entry.id);
                return (
                  <button
                    key={entry.id}
                    onClick={() => handleToggleBoardAdmin(entry.id, isAdminEntry)}
                    className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-3 text-left transition ${
                      isAdminEntry
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-white/70 bg-white/75 text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <AvatarCircle
                        avatar={entry.avatar}
                        color={entry.color}
                        name={entry.name}
                        size="sm"
                      />
                      <span className="truncate">{entry.name}</span>
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.2em]">
                      {isAdminEntry ? "Admin" : "Make admin"}
                    </span>
                  </button>
                );
              })}
            </div>
            {!otherParticipants.length ? (
              <p className="mt-3 text-xs text-slate-500">Invite teammates to grant access.</p>
            ) : null}
            {accessError ? <p className="mt-3 text-xs font-semibold text-rose-600">{accessError}</p> : null}
            </div>
          ) : null}
        </header>

        <SideMission slug={slug} profile={profile} />

        <JourneyBoard key={`${slug}:${profile.id}:${state?.journey ? 'guided' : 'classic'}`} active={!!state?.journey} slug={slug} profile={profile}>{(journeyContext: JourneyBoardContext) => <>
        <section className="relative z-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {categoryOrder.map((category) => {
            const meta = theme.categories[category];
            const noteList = notesByCategory[category];
            const isHighlighted = recentCategory === category;

            return (
              <div
                key={category}
                data-retro-category={category}
                className={`glass-panel relative flex h-full flex-col gap-4 bg-gradient-to-br ${meta.gradient} p-4 sm:p-5 ${
                  isHighlighted ? "animate-pulseGlow" : ""
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-display text-slate-900 sm:text-2xl">{meta.title}</h2>
                      <p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-500">
                        {meta.subtitle}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="chip text-[10px]">{noteList.length}</span>
                      {journeyContext.journeyEnabled && journeyContext.canFacilitate && (category === "well" || category === "didnt") && <ColumnRevealSwitch
                        label={category === "well" ? "Reveal what went well" : "Reveal what needs improvement"}
                        checked={journeyContext.revealEnabled[category]}
                        disabled={journeyContext.revealBusy !== null || room.pending > 0}
                        busy={journeyContext.revealBusy === category}
                        descriptionId={`reveal-${category}-status`}
                        onChange={enabled => { void journeyContext.setReveal(category, enabled).catch(() => {}); }}
                      />}
                      <span className={`h-3 w-3 rounded-full ${meta.accent}`} />
                    </div>
                  </div>
                  <p className="text-sm text-slate-600">{meta.vibe}</p>
                  {journeyContext.journeyEnabled && (category === "well" || category === "didnt") && <p
                    id={`reveal-${category}-status`}
                    role="status"
                    data-column-sharing={journeyContext.revealEnabled[category] ? "public" : "private"}
                    className={`flex items-center gap-1.5 text-[11px] font-medium ${journeyContext.revealEnabled[category] ? 'text-emerald-700' : 'text-slate-500'}`}
                  >
                    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{journeyContext.revealEnabled[category] ? <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></> : <><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>}</svg>
                    {journeyContext.revealBusy === category ? 'Updating reveal…' : journeyContext.revealEnabled[category] ? 'New cards are shared on submit' : 'New cards stay private'}
                    <span className="sr-only">Already revealed cards remain visible when the switch is turned off.</span>
                  </p>}
                </div>

                {(!journeyContext.journeyEnabled || category === "action") ? <div className="rounded-2xl border border-white/70 bg-white/80 p-3.5 shadow-sm sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
                      Add a card
                    </span>
                    <button
                      onClick={() => handlePromptShuffle(category)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                    >
                      Shuffle prompt
                    </button>
                  </div>
                  <p className="mt-2 text-sm font-medium text-slate-700">{prompts[category]}</p>
                  <textarea
                    aria-label={`New card in ${meta.title}`}
                    value={drafts[category]}
                    onChange={(event) => handleDraftChange(category, event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing && !room.pending && drafts[category].trim()) {
                        event.preventDefault();
                        void handleAddNote(category);
                      }
                    }}
                    placeholder={
                      category === "action"
                        ? "Name a concrete improvement. It starts assigned to you, and you can reassign it below."
                        : "Type a thought, a story, or a small win..."
                    }
                    className="mt-3 min-h-[120px] w-full resize-none rounded-xl border border-white/60 bg-white/90 px-4 py-3 text-[15px] leading-6 text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">⌘ / Ctrl + Enter to add</p>

                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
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
                      disabled={room.pending > 0 || !drafts[category].trim()}
                      onClick={() => handleAddNote(category)}
                      className="w-full rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-white shadow-sm transition hover:-translate-y-0.5 sm:w-auto"
                    >
                      {meta.cta}
                    </button>
                  </div>
                </div> : <PrivateWriting category={category} label={meta.title} submitLabel={meta.cta} store={journeyContext.store} reflections={notes.filter(note => note.category !== "action")} />}

                {journeyContext.journeyEnabled && (category === "well" || category === "didnt") && (journeyContext.otherActivity[category] ?? 0) > 0 ? (
                  <div aria-label={`${journeyContext.otherActivity[category]} private cards submitted and waiting for reveal`} className="private-activity rounded-2xl border p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-slate-600">{journeyContext.otherActivity[category]} other participants’ private {journeyContext.otherActivity[category] === 1 ? "card" : "cards"} submitted · waiting for reveal</span>
                      <span aria-hidden="true" className="text-slate-400">◌</span>
                    </div>
                    <div aria-hidden="true" className="mt-3 max-h-80 space-y-2 overflow-y-auto">
                      {Array.from({ length: journeyContext.otherActivity[category] ?? 0 }, (_, i) => <div key={i} data-private-placeholder className="private-card-placeholder rounded-xl border p-3" style={{ contentVisibility: 'auto', containIntrinsicSize: '80px' }}>
                        <div className="h-2 w-20 rounded bg-slate-200/90 blur-[1px]" />
                        <div className="mt-2 h-2 w-full rounded bg-slate-200/80 blur-[2px]" />
                        <div className="mt-2 h-2 w-3/5 rounded bg-slate-200/70 blur-[2px]" />
                      </div>)}
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500">Note contents stay private until revealed.</p>
                  </div>
                ) : null}

                <div className="flex flex-1 flex-col gap-4">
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
                          participants={allCrew}
                          actionCompletedLabel={meta.completedLabel}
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
              </div>
            );
          })}
        </section>

        <section className="glass-panel flex flex-col gap-3 p-4 text-sm text-slate-600 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-display text-slate-900">Closing ritual</h3>
            <div className="chip">Tip: Pick 1-2 seeds to ship this week</div>
          </div>
          <p>
            Rally around the highest energy notes, tag owners out loud, and celebrate a small win
            before you end the call.
          </p>
        </section>
        </>}</JourneyBoard>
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
  participants,
  actionCompletedLabel,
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
  participants: { id: string; name: string; avatar: string; color: string; isSelf?: boolean }[];
  actionCompletedLabel?: string;
  onVote: (noteId: string) => void;
  onToggleReaction: (noteId: string, sticker: string) => void;
  onUpdateText: (noteId: string, text: string, expectedText:string) => Promise<void>;
  onUpdateActionDetails: (
    noteId: string,
    payload: {
      ownerId?: string;
      ownerName?: string;
      ownerAvatar?: string;
      ownerColor?: string;
      actionStatus?: ActionStatus;
    }
  ) => Promise<void>;
  onToggleComplete: (noteId: string) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState(note.text);
  const [editBaseText, setEditBaseText] = useState(note.text);
  const [showReactions, setShowReactions] = useState(false);
  const [showStamps, setShowStamps] = useState(false);
  const [showOwnerPicker, setShowOwnerPicker] = useState(false);
  const [customOwnerDraft, setCustomOwnerDraft] = useState("");
  const ownerPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showOwnerPicker) return;
    const onMouseDown = (e: MouseEvent) => {
      if (ownerPickerRef.current?.contains(e.target as Node)) return;
      setShowOwnerPicker(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [showOwnerPicker]);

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
  const ownerName = note.ownerName?.trim() || "";
  const ownerParticipant = ownerName
    ? participants.find((p) => p.id === note.ownerId) ?? null
    : null;
  // Use live participant data when online, fall back to stored snapshot
  const displayOwnerAvatar = ownerParticipant?.avatar ?? note.ownerAvatar ?? "";
  const displayOwnerColor = ownerParticipant?.color ?? note.ownerColor ?? "#FCA54C";

  const assignOwner = async (id: string, name: string, avatar: string, color: string) => {
    try { await onUpdateActionDetails(note.id, { ownerId: id, ownerName: name, ownerAvatar: avatar, ownerColor: color }); } catch { return; }
    setShowOwnerPicker(false);
    setCustomOwnerDraft("");
  };

  const assignCustomOwner = async () => {
    const name = customOwnerDraft.trim();
    if (!name) return;
    try { await onUpdateActionDetails(note.id, { ownerId: "", ownerName: name, ownerAvatar: "", ownerColor: "" }); } catch { return; }
    setShowOwnerPicker(false);
    setCustomOwnerDraft("");
  };

  const clearOwner = async () => {
    try { await onUpdateActionDetails(note.id, { ownerId: "", ownerName: "", ownerAvatar: "", ownerColor: "" }); } catch { return; }
  };

  return (
    <div data-note-id={note.id} className={`note-card relative p-4${showOwnerPicker ? " z-10" : ""}`}>
      <ReactionAtmosphere note={note} />
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          {note.sticker && !isAction ? (
            <span className="text-lg" aria-hidden="true">
              {note.sticker}
            </span>
          ) : null}
          {isEditing ? (
            <div className="min-w-0 flex-1">
            <textarea
              value={draftText}
              onChange={(event) => setDraftText(event.target.value)}
              className="min-h-[72px] w-full resize-none rounded-xl border border-white/60 bg-white/90 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
              aria-label="Edit note"
            />
            {note.text !== editBaseText ? <p role="status" className="mt-2 text-xs text-amber-900">Someone edited this note. Latest text: {note.text}. Your draft is kept.</p> : null}
            </div>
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
              {note.text !== editBaseText ? (
                <button
                  type="button"
                  onClick={() => setEditBaseText(note.text)}
                  className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900"
                  title="Keep your draft and allow saving over the latest note text."
                >
                  Keep my draft over latest edit
                </button>
              ) : null}
              <button
                disabled={note.text !== editBaseText}
                onClick={async () => {
                  const trimmed = draftText.trim();
                  if (trimmed) {
                    try { await onUpdateText(note.id, trimmed, editBaseText); setIsEditing(false); } catch {}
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
                setEditBaseText(note.text); setIsEditing(true);
              }}
              className="rounded-full border border-slate-200 bg-white/80 px-3 py-1 text-xs font-semibold text-slate-600"
            >
              Edit
            </button>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {reactionEntries.filter(([key]) => key.startsWith("stamp:")).map(([kind, count]) => {
          const active = userReactionSet.has(kind);
          const names = (reactions[kind] ?? []).map(id => participants.find(person => person.id === id)?.name ?? "Teammate");
          return <button key={kind} data-reaction-key={kind} className="card-stamp-mark" aria-pressed={active} aria-label={`${cardStampLabels[kind] ?? "Stamp"}: ${count}. ${names.join(", ")}. ${active ? "Remove your stamp" : "Add your stamp"}`} title={`${cardStampLabels[kind]} · ${names.join(", ")}`} onClick={event => {
            if (active && count === 1) event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(".stamp-trigger")?.focus();
            onToggleReaction(note.id, kind);
          }}>
            <CardStamp kind={kind} /><span className="card-stamp-count">{count}</span><span className="text-[10px] font-semibold">{cardStampLabels[kind]}</span>
          </button>;
        })}
        <button type="button" className="stamp-trigger" aria-expanded={showStamps} aria-controls={`stamp-palette-${note.id}`} onClick={() => setShowStamps(value => !value)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 15v-3c0-2 2-3 2-5a2 2 0 0 1 4 0c0 2 2 3 2 5v3M5 15h14v4H5Zm-1 6h16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {showStamps ? "Close stamps" : "Stamp"}
        </button>
      </div>
      {reactionEntries.some(([key]) => key.startsWith("stamp:")) ? <details className="stamp-credits mt-2 text-xs text-slate-500">
        <summary className="cursor-pointer py-1">Who stamped?</summary>
        <ul className="mt-1 space-y-1 rounded-xl bg-slate-50 p-3">
          {reactionEntries.filter(([key]) => key.startsWith("stamp:")).map(([kind]) => <li key={kind}><span className="font-semibold text-slate-700">{cardStampLabels[kind]}: </span>{(reactions[kind] ?? []).map(id => participants.find(person => person.id === id)?.name ?? "Teammate").join(", ")}</li>)}
        </ul>
      </details> : null}
      {showStamps ? <div id={`stamp-palette-${note.id}`} className="stamp-palette" role="group" aria-label="Choose a stamp" onKeyDown={event => {
        if (event.key === "Escape") { setShowStamps(false); event.currentTarget.closest(".note-card")?.querySelector<HTMLButtonElement>(".stamp-trigger")?.focus(); }
      }}>
        <p className="col-span-2 text-xs text-slate-500">Leave your mark. Select it again to remove yours.</p>
        {cardStampOptions.map(kind => <button key={kind} type="button" aria-label={cardStampLabels[kind]} aria-pressed={userReactionSet.has(kind)} onClick={event => {
          onToggleReaction(note.id, kind);
          event.currentTarget.closest(".note-card")?.querySelector<HTMLButtonElement>(".stamp-trigger")?.focus();
          setShowStamps(false);
        }}><CardStamp kind={kind} /><span>{cardStampLabels[kind]}</span></button>)}
      </div> : null}
      {!isAction && reactionEntries.some(([key]) => !key.startsWith("stamp:")) ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {reactionEntries.filter(([key]) => !key.startsWith("stamp:")).map(([sticker, count]) => {
            const isActive = userReactionSet.has(sticker);
            return (
              <button
                key={sticker}
                data-reaction-key={sticker}
                aria-pressed={isActive}
                aria-label={`${reactionLabels[sticker] ?? sticker}: ${count}`}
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
        <div className="mt-2 grid grid-cols-6 gap-1 rounded-xl border border-white/70 bg-white/90 p-2 shadow-sm" role="group" aria-label="Choose a reaction">
          {note.category === "didnt" ? <p className="col-span-6 px-1 py-1 text-xs font-medium text-slate-600">Express a concern or show support</p> : null}
          {(note.category === "didnt" ? [...dissatisfactionStickerOptions, ...positiveStickerOptions] : positiveStickerOptions).map((sticker) => {
            const isActive = userReactionSet.has(sticker);
            return (
              <button
                key={sticker}
                aria-label={reactionLabels[sticker] ?? sticker}
                title={reactionLabels[sticker] ?? sticker}
                aria-pressed={isActive}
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
                  onClick={() => { void onUpdateActionDetails(note.id, { actionStatus: option.id }).catch(() => {}); }}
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
          <div className="relative mt-3" ref={ownerPickerRef}>
            {ownerName ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowOwnerPicker((v) => !v)}
                  className="flex flex-1 items-center gap-2 rounded-xl border border-white/70 bg-white/90 px-3 py-2 text-sm text-slate-800 hover:bg-white/95 transition"
                >
                  {displayOwnerAvatar ? (
                    <AvatarCircle
                      avatar={displayOwnerAvatar}
                      color={displayOwnerColor}
                      name={ownerName}
                      size="xs"
                    />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-600">
                      {ownerName.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="font-medium">{ownerName}</span>
                </button>
                <button
                  type="button"
                  onClick={clearOwner}
                  className="rounded-full border border-white/70 bg-white/80 px-2 py-2 text-xs text-slate-500 hover:text-slate-800 transition"
                  title="Clear owner"
                >
                  ✕
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowOwnerPicker((v) => !v)}
                className="w-full rounded-xl border border-dashed border-slate-300 bg-white/70 px-3 py-2 text-sm text-slate-500 hover:bg-white/90 transition text-left"
              >
                + Assign owner
              </button>
            )}
            {showOwnerPicker && (
              <div data-open="true" className="retro-popover absolute left-0 right-0 top-full z-50 mt-1 rounded-2xl border border-white/70 bg-white/95 shadow-bloom backdrop-blur-sm p-2">
                {participants.length > 0 && (
                  <>
                    <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                      Current crew
                    </p>
                    {participants.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => assignOwner(p.id, p.name, p.avatar, p.color)}
                        className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-100 transition"
                      >
                        <AvatarCircle avatar={p.avatar} color={p.color} name={p.name} size="xs" />
                        <span className="font-medium">{p.name}</span>
                        {p.isSelf && (
                          <span className="ml-auto text-[10px] font-semibold text-slate-400">you</span>
                        )}
                      </button>
                    ))}
                    <div className="my-1 border-t border-slate-100" />
                  </>
                )}
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  Someone else
                </p>
                <div className="flex gap-1 px-1 pb-1">
                  <input
                    autoFocus
                    value={customOwnerDraft}
                    onChange={(e) => setCustomOwnerDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") { e.preventDefault(); assignCustomOwner(); }
                      if (e.key === "Escape") setShowOwnerPicker(false);
                    }}
                    placeholder="Type a name…"
                    className="flex-1 rounded-xl border border-white/70 bg-white/90 px-3 py-1.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  />
                  <button
                    type="button"
                    onClick={assignCustomOwner}
                    className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Set
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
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
            {actionStatus === "done"
              ? (actionCompletedLabel ?? "Planted")
              : `Mark ${(actionCompletedLabel ?? "planted").toLowerCase()}`}
          </button>
        ) : null}
      </div>
    </div>
  );
});

function ThemeAtmosphere({ themeId }: { themeId: string }) {
  const scene = themeAtmospheres[themeId] ?? themeAtmospheres.garden;

  return (
    <div aria-hidden="true" className="theme-atmosphere theme-atmosphere--visible">
      <div className="theme-atmosphere__base" style={{ background: scene.base }} />
      <div className="theme-atmosphere__veil" style={{ background: scene.veil }} />
      {scene.elements.map((element, index) => (
        <span
          key={`${themeId}-${element.kind}-${index}`}
          className={`theme-atmosphere__${element.kind}`}
          style={element.style}
        />
      ))}
    </div>
  );
}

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

function MusicIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 18V6l10-2v12" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="16.5" cy="16" r="2.5" />
    </svg>
  );
}

function SpeakerOnIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 10h4l5-4v12l-5-4H4z" />
      <path d="M16 9.5a4.5 4.5 0 0 1 0 5" />
      <path d="M18.5 7a8 8 0 0 1 0 10" />
    </svg>
  );
}

function SpeakerOffIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 10h4l5-4v12l-5-4H4z" />
      <path d="M17 9l4 6" />
      <path d="M21 9l-4 6" />
    </svg>
  );
}

function PlayIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
    >
      <path d="M8 6.5v11l9-5.5-9-5.5z" />
    </svg>
  );
}

function PauseIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
    >
      <path d="M7 6h4v12H7zM13 6h4v12h-4z" />
    </svg>
  );
}

function ResetIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.2 4.2L19 7.3" />
    </svg>
  );
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function PaletteIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3a9 9 0 1 0 0 18h1.2a2.3 2.3 0 0 0 0-4.6h-.9a1.6 1.6 0 0 1 0-3.2H15a6 6 0 0 0 0-12z" />
      <circle cx="7.5" cy="11" r="1" />
      <circle cx="10" cy="7.5" r="1" />
      <circle cx="15" cy="8" r="1" />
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
