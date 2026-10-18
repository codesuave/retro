import type { Commitment } from "./journey";
export type RetroCategory = "well" | "didnt" | "action";
export type Energy = "low" | "mid" | "high";
export type ActionStatus = "open" | "in_progress" | "done";

export type RetroNote = {
  version?: number;
  revealPosition?: number;
  linkedNoteIds?: string[];
  commitment?: Commitment;
  id: string;
  category: RetroCategory;
  text: string;
  authorId: string;
  author: string;
  avatar: string;
  color: string;
  createdAt: number;
  energy: Energy;
  sticker?: string;
  voters?: string[];
  votes?: Record<string, string>;
  reactions?: Record<string, string[]>;
  completed?: boolean;
  editedAt?: number;
  completedAt?: number;
  actionStatus?: ActionStatus;
  ownerId?: string;
  ownerName?: string;
  ownerAvatar?: string;
  ownerColor?: string;
  carriedFromBoardSlug?: string;
  carriedFromBoardTitle?: string;
  carriedAt?: number;
};

export type RetroBoard = {
  slug: string;
  title: string;
  notes: RetroNote[];
};

export type RetroTimer = {
  running: boolean;
  remainingMs: number;
  durationMs: number;
  lastTickAt: number | null;
  musicOn: boolean;
  ownerId: string | null;
  ownerConnectionId: number | null;
};

export type RetroBoardSnapshot = {
  notes: RetroNote[];
  themeId: string;
  settings: {
    sortByVotes: boolean;
  };
  access: {
    authorId: string;
    admins: string[];
  };
};

export type RetroBoardStats = {
  noteCount: number;
  wellCount: number;
  didntCount: number;
  actionCount: number;
  openActionCount: number;
  completedActionCount: number;
  carriedActionCount: number;
};

export type ThemeCategoryMeta = {
  title: string;
  subtitle: string;
  vibe: string;
  gradient: string;
  accent: string;
  cta: string;
  completedLabel?: string;
};

export type RetroTheme = {
  id: string;
  name: string;
  categories: Record<RetroCategory, ThemeCategoryMeta>;
};

export const retroThemes: RetroTheme[] = [
  {
    id: "garden",
    name: "Garden Glow",
    categories: {
      well: {
        title: "Sunbeams",
        subtitle: "What went well",
        vibe: "Glow up the wins and amplify the good stuff.",
        gradient: "from-amber-100/80 via-amber-50 to-rose-50",
        accent: "bg-amber-400",
        cta: "Add sunbeam"
      },
      didnt: {
        title: "Storm Clouds",
        subtitle: "What didn't go well",
        vibe: "Name the friction so the weather clears.",
        gradient: "from-slate-100/80 via-slate-50 to-indigo-50",
        accent: "bg-slate-400",
        cta: "Name storm"
      },
      action: {
        title: "Seeds to Plant",
        subtitle: "Action items",
        vibe: "Turn insights into gentle, doable experiments.",
        gradient: "from-emerald-100/80 via-emerald-50 to-teal-50",
        accent: "bg-emerald-400",
        cta: "Plant seed",
        completedLabel: "Planted"
      }
    }
  },
  {
    id: "voyage",
    name: "Voyage",
    categories: {
      well: {
        title: "Tailwinds",
        subtitle: "What went well",
        vibe: "Call out the gusts that moved the ship forward.",
        gradient: "from-teal-100/80 via-cyan-50 to-sky-50",
        accent: "bg-teal-400",
        cta: "Capture tailwind"
      },
      didnt: {
        title: "Headwinds",
        subtitle: "What didn't go well",
        vibe: "Spot the drag so the route gets smoother.",
        gradient: "from-slate-100/80 via-blue-50 to-indigo-50",
        accent: "bg-slate-500",
        cta: "Name headwind"
      },
      action: {
        title: "Next Port",
        subtitle: "Action items",
        vibe: "Pick the next stop and assign a steady captain.",
        gradient: "from-emerald-100/80 via-teal-50 to-cyan-50",
        accent: "bg-emerald-500",
        cta: "Chart next port",
        completedLabel: "Docked"
      }
    }
  },
  {
    id: "campfire",
    name: "Campfire",
    categories: {
      well: {
        title: "Warm Embers",
        subtitle: "What went well",
        vibe: "Name the moments that kept the fire glowing.",
        gradient: "from-orange-100/80 via-amber-50 to-yellow-50",
        accent: "bg-orange-400",
        cta: "Add ember"
      },
      didnt: {
        title: "Smoke Signals",
        subtitle: "What didn't go well",
        vibe: "Surface the signals that something needs air.",
        gradient: "from-stone-100/80 via-neutral-50 to-slate-50",
        accent: "bg-stone-400",
        cta: "Send signal"
      },
      action: {
        title: "Next Trail",
        subtitle: "Action items",
        vibe: "Choose a clear trail and pack what you need.",
        gradient: "from-lime-100/80 via-green-50 to-emerald-50",
        accent: "bg-lime-500",
        cta: "Mark trail",
        completedLabel: "Trail blazed"
      }
    }
  },
  {
    id: "studio",
    name: "Creative Studio",
    categories: {
      well: {
        title: "Highlights",
        subtitle: "What went well",
        vibe: "Capture the takes worth replaying.",
        gradient: "from-pink-100/80 via-rose-50 to-orange-50",
        accent: "bg-rose-400",
        cta: "Add highlight"
      },
      didnt: {
        title: "Frictions",
        subtitle: "What didn't go well",
        vibe: "Name the static so the signal clears.",
        gradient: "from-gray-100/80 via-zinc-50 to-slate-50",
        accent: "bg-zinc-400",
        cta: "Log friction"
      },
      action: {
        title: "Remix Plan",
        subtitle: "Action items",
        vibe: "Decide the next mix move and assign a producer.",
        gradient: "from-violet-100/80 via-fuchsia-50 to-pink-50",
        accent: "bg-violet-400",
        cta: "Remix step",
        completedLabel: "Released"
      }
    }
  },
  {
    id: "aurora",
    name: "Aurora Drift",
    categories: {
      well: {
        title: "Light Trails",
        subtitle: "What went well",
        vibe: "Catch the moments of momentum that lit up the sprint.",
        gradient: "from-emerald-100/80 via-cyan-50 to-sky-50",
        accent: "bg-cyan-400",
        cta: "Catch light"
      },
      didnt: {
        title: "Whiteouts",
        subtitle: "What didn't go well",
        vibe: "Name where the signal blurred and the route got fuzzy.",
        gradient: "from-slate-100/80 via-blue-50 to-cyan-50",
        accent: "bg-sky-400",
        cta: "Mark whiteout"
      },
      action: {
        title: "North Stars",
        subtitle: "Action items",
        vibe: "Pick a guiding marker and make the next stretch obvious.",
        gradient: "from-lime-100/80 via-emerald-50 to-cyan-50",
        accent: "bg-emerald-400",
        cta: "Set north star",
        completedLabel: "Charted"
      }
    }
  },
  {
    id: "desert",
    name: "Desert Bloom",
    categories: {
      well: {
        title: "Golden Hours",
        subtitle: "What went well",
        vibe: "Highlight the warm stretches where the team moved in sync.",
        gradient: "from-orange-100/80 via-amber-50 to-rose-50",
        accent: "bg-amber-400",
        cta: "Hold golden hour"
      },
      didnt: {
        title: "Dust Devils",
        subtitle: "What didn't go well",
        vibe: "Surface the swirls that scattered focus and slowed the group.",
        gradient: "from-stone-100/80 via-orange-50 to-yellow-50",
        accent: "bg-orange-400",
        cta: "Name dust devil"
      },
      action: {
        title: "Oasis Moves",
        subtitle: "Action items",
        vibe: "Choose the next move that makes the path feel livable again.",
        gradient: "from-emerald-100/80 via-lime-50 to-amber-50",
        accent: "bg-lime-500",
        cta: "Map oasis move",
        completedLabel: "Found oasis"
      }
    }
  },
  {
    id: "nocturne",
    name: "Nocturne",
    categories: {
      well: {
        title: "Blue Notes",
        subtitle: "What went well",
        vibe: "Call out the smooth moments worth carrying into the next set.",
        gradient: "from-indigo-100/80 via-violet-50 to-fuchsia-50",
        accent: "bg-indigo-400",
        cta: "Drop blue note"
      },
      didnt: {
        title: "Off Beats",
        subtitle: "What didn't go well",
        vibe: "Name the misses, static, and stumbles that broke the groove.",
        gradient: "from-slate-100/80 via-indigo-50 to-blue-50",
        accent: "bg-slate-500",
        cta: "Catch off beat"
      },
      action: {
        title: "Next Set",
        subtitle: "Action items",
        vibe: "Line up the next move with a clear lead and a steady tempo.",
        gradient: "from-purple-100/80 via-violet-50 to-pink-50",
        accent: "bg-violet-500",
        cta: "Queue next set",
        completedLabel: "Played"
      }
    }
  }
];

export const promptDeck: Record<RetroCategory, string[]> = {
  well: [
    "A moment you felt proud of the team.",
    "A ritual or habit that boosted momentum.",
    "A surprise win that deserves a replay.",
    "A collaboration that felt effortless.",
    "A decision that saved us time or stress."
  ],
  didnt: [
    "A bottleneck that slowed the flow.",
    "A miscommunication worth untangling.",
    "A tool or process that drained energy.",
    "A risk we ignored until it bubbled up.",
    "A moment we felt stuck or uncertain."
  ],
  action: [
    "A tiny experiment we can run this week.",
    "A decision we can make to unblock work.",
    "A guardrail that will protect focus.",
    "A celebration we want to repeat.",
    "A follow-up that deserves an owner."
  ]
};

export const energyOptions: { id: Energy; label: string; tone: string }[] = [
  { id: "low", label: "Soft", tone: "bg-slate-200 text-slate-700" },
  { id: "mid", label: "Steady", tone: "bg-amber-200 text-amber-800" },
  { id: "high", label: "Bold", tone: "bg-rose-200 text-rose-700" }
];

export const positiveStickerOptions = [
  "✨",
  "🎉",
  "💡",
  "🚀",
  "🌈",
  "🧠",
  "🪄",
  "🏆",
  "💬",
  "🌟"
];
export const dissatisfactionStickerOptions = ["😕", "😞", "😣", "😤", "😢", "👎"];
export const cardStampOptions = ["stamp:love", "stamp:idea", "stamp:discuss", "stamp:needs-work"];
export const stickerOptions = [...positiveStickerOptions, ...dissatisfactionStickerOptions, ...cardStampOptions];
export const cardStampLabels: Record<string, string> = { "stamp:love": "Love it", "stamp:idea": "Great idea", "stamp:discuss": "Let's discuss", "stamp:needs-work": "Needs work" };
export const reactionLabels: Record<string, string> = {
  "✨": "Sparkling", "🎉": "Celebrate", "💡": "Good idea", "🚀": "Let's go", "🌈": "Love this", "🧠": "Insightful", "🪄": "Magic", "🏆": "Great work", "💬": "Let's discuss", "🌟": "Standout",
  "😕": "Concerned", "😞": "Disappointed", "😣": "Struggling", "😤": "Frustrated", "😢": "Sad", "👎": "Needs improvement"
};

export const actionStatusOptions: { id: ActionStatus; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "in_progress", label: "Doing" },
  { id: "done", label: "Done" }
];

export function pickRandomThemeId(): string {
  return retroThemes[Math.floor(Math.random() * retroThemes.length)]?.id ?? retroThemes[0]?.id ?? "garden";
}

export function getThemeById(id: string): RetroTheme {
  return retroThemes.find((theme) => theme.id === id) ?? retroThemes[0];
}

export function normalizeActionStatus(note: Pick<RetroNote, "category" | "actionStatus" | "completed">) {
  if (note.category !== "action") return "open" as ActionStatus;
  if (note.actionStatus === "done" || note.completed) return "done" as ActionStatus;
  if (note.actionStatus === "in_progress") return "in_progress" as ActionStatus;
  return "open" as ActionStatus;
}

export function normalizeRetroNote(note: Partial<RetroNote>): RetroNote {
  const category = note.category === "well" || note.category === "didnt" || note.category === "action"
    ? note.category
    : "well";
  const base: RetroNote = {
    id: String(note.id || createId()),
    category,
    text: String(note.text || "").trim().slice(0, 4000),
    authorId: String(note.authorId || ""),
    author: String(note.author || "Anonymous").slice(0, 30),
    avatar: String(note.avatar || "🌿"),
    color: String(note.color || "#FCA54C"),
    createdAt: typeof note.createdAt === "number" ? note.createdAt : Date.now(),
    energy: note.energy === "low" || note.energy === "high" ? note.energy : "mid"
  };

  const normalized: RetroNote = {
    ...note,
    ...base,
    sticker: typeof note.sticker === "string" ? note.sticker : undefined,
    voters: Array.isArray(note.voters) ? Array.from(new Set(note.voters.filter(Boolean))) : note.votes && typeof note.votes === "object" ? Object.keys(note.votes) : [],
    votes: note.votes,
    reactions: note.reactions && typeof note.reactions === "object" ? note.reactions : {},
    editedAt: typeof note.editedAt === "number" ? note.editedAt : undefined
  };

  if (category === "action") {
    const status = normalizeActionStatus({
      category,
      actionStatus: note.actionStatus,
      completed: note.completed
    });
    normalized.actionStatus = status;
    normalized.completed = status === "done";
    normalized.completedAt =
      status === "done" && typeof note.completedAt === "number" ? note.completedAt : undefined;
    normalized.ownerId = typeof note.ownerId === "string" ? note.ownerId : undefined;
    normalized.ownerName =
      typeof note.ownerName === "string" ? note.ownerName.trim().slice(0, 30) : undefined;
    normalized.ownerAvatar = typeof note.ownerAvatar === "string" ? note.ownerAvatar : undefined;
    normalized.ownerColor = typeof note.ownerColor === "string" ? note.ownerColor : undefined;
    normalized.carriedFromBoardSlug =
      typeof note.carriedFromBoardSlug === "string" ? note.carriedFromBoardSlug : undefined;
    normalized.carriedFromBoardTitle =
      typeof note.carriedFromBoardTitle === "string" ? note.carriedFromBoardTitle : undefined;
    normalized.carriedAt = typeof note.carriedAt === "number" ? note.carriedAt : undefined;
  }

  return normalized;
}

export function normalizeSnapshot(
  snapshot: Partial<RetroBoardSnapshot> | null | undefined,
  fallbackAuthorId = ""
): RetroBoardSnapshot {
  return {
    notes: Array.isArray(snapshot?.notes) ? snapshot!.notes.map((note) => normalizeRetroNote(note)) : [],
    themeId: typeof snapshot?.themeId === "string" ? snapshot.themeId : "garden",
    settings: {
      sortByVotes: Boolean(snapshot?.settings?.sortByVotes)
    },
    access: {
      authorId: typeof snapshot?.access?.authorId === "string" ? snapshot.access.authorId : fallbackAuthorId,
      admins: Array.isArray(snapshot?.access?.admins)
        ? Array.from(new Set(snapshot!.access.admins.filter(Boolean)))
        : []
    }
  };
}

export function getBoardStats(notes: RetroNote[]): RetroBoardStats {
  return notes.reduce<RetroBoardStats>(
    (acc, note) => {
      acc.noteCount += 1;
      if (note.category === "well") acc.wellCount += 1;
      if (note.category === "didnt") acc.didntCount += 1;
      if (note.category === "action") {
        acc.actionCount += 1;
        if (note.commitment && (note.commitment.mergedInto || !["committed", "in_progress", "done"].includes(note.commitment.status))) return acc;
        if ((note.commitment?.status ?? normalizeActionStatus(note)) === "done") {
          acc.completedActionCount += 1;
        } else {
          acc.openActionCount += 1;
        }
        if (note.carriedFromBoardSlug) {
          acc.carriedActionCount += 1;
        }
      }
      return acc;
    },
    {
      noteCount: 0,
      wellCount: 0,
      didntCount: 0,
      actionCount: 0,
      openActionCount: 0,
      completedActionCount: 0,
      carriedActionCount: 0
    }
  );
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "")
    .slice(0, 48);
}

export function titleFromSlug(slug: string): string {
  if (!slug) return "Untitled Retro";
  return slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `note-${Math.random().toString(36).slice(2, 10)}`;
}

export function getRandomPrompt(category: RetroCategory): string {
  const prompts = promptDeck[category];
  return prompts[Math.floor(Math.random() * prompts.length)] ?? "";
}
