import { createId } from "./retro";

export type UserProfile = {
  id: string;
  name: string;
  nameLocked: boolean;
  avatar: string;
  color: string;
};

export const avatarOptions = [
  "🌿",
  "🌞",
  "🌊",
  "🔥",
  "✨",
  "🪴",
  "🍄",
  "🦋",
  "🧠",
  "🚀"
];

export const colorOptions = [
  "#FCA54C",
  "#F472B6",
  "#60A5FA",
  "#34D399",
  "#A78BFA",
  "#FB7185",
  "#FBBF24",
  "#38BDF8"
];

const profileKey = "retro-profile-v1";

function profileStorageKey(scope?: string) {
  return scope ? `${profileKey}:${scope}` : profileKey;
}

function randomFrom<T>(items: T[]) {
  return items[Math.floor(Math.random() * items.length)] ?? items[0];
}

function fallbackProfile(): UserProfile {
  return {
    id: createId(),
    name: "",
    nameLocked: false,
    avatar: randomFrom(avatarOptions),
    color: randomFrom(colorOptions)
  };
}

export function loadProfile(scope?: string): UserProfile {
  if (typeof window === "undefined") {
    return {
      id: "server",
      name: "",
      nameLocked: false,
      avatar: avatarOptions[0],
      color: colorOptions[0]
    };
  }

  const stored = window.localStorage.getItem(profileStorageKey(scope));
  if (!stored) {
    const fresh = fallbackProfile();
    window.localStorage.setItem(profileStorageKey(scope), JSON.stringify(fresh));
    return fresh;
  }

  try {
    const parsed = JSON.parse(stored) as Partial<UserProfile>;
    return {
      id: parsed.id || createId(),
      name: parsed.name || "",
      nameLocked: parsed.nameLocked ?? false,
      avatar: parsed.avatar || randomFrom(avatarOptions),
      color: parsed.color || randomFrom(colorOptions)
    };
  } catch {
    const fresh = fallbackProfile();
    window.localStorage.setItem(profileStorageKey(scope), JSON.stringify(fresh));
    return fresh;
  }
}

export function saveProfile(profile: UserProfile, scope?: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(profileStorageKey(scope), JSON.stringify(profile));
}

export function sanitizeName(input: string) {
  return input.trim().slice(0, 30);
}

export function initialsFromName(name: string) {
  const cleaned = name.trim();
  if (!cleaned) return "?";
  const parts = cleaned.split(/\s+/).slice(0, 2);
  const initials = parts.map((part) => part[0]?.toUpperCase()).join("");
  return initials || cleaned.charAt(0).toUpperCase();
}
