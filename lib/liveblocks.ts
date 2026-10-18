"use client";

import { LiveList, LiveObject, createClient } from "@liveblocks/client";
import { createRoomContext } from "@liveblocks/react";
import { loadProfile } from "./profile";
import type { RetroNote, RetroTimer } from "./retro";

export type Presence = {
  userId: string;
  name: string;
  avatar: string;
  color: string;
};

export type CrewMember = { name: string; avatar: string; color: string };

export type Storage = {
  notes: LiveList<LiveObject<RetroNote>>;
  timer: LiveObject<RetroTimer>;
  title: LiveObject<{ value: string }>;
  theme: LiveObject<{ id: string }>;
  access: LiveObject<{ authorId: string; admins: string[]; coAuthors?: string[] }>;
  settings: LiveObject<{ sortByVotes: boolean }>;
  crew: LiveObject<Record<string, CrewMember>>;
};

const client = createClient({
  authEndpoint: async (room) => {
    const response = await fetch("/api/liveblocks-auth", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({ room, user: loadProfile(room) })
    });

    if (!response.ok) {
      const message = await response
        .text()
        .then((body) => {
          const trimmed = body.trim();
          if (!trimmed) return "";
          try {
            const parsed = JSON.parse(trimmed) as { error?: string };
            return parsed.error || trimmed;
          } catch {
            return trimmed;
          }
        })
        .catch(() => "");

      if (response.status === 401 || response.status === 403 || response.status === 404) {
        return {
          error: "forbidden" as const,
          reason: message || `Request rejected with status ${response.status}`
        };
      }

      throw new Error(`Liveblocks auth failed (${response.status}): ${message || "Unknown error"}`);
    }

    return await response.json();
  }
});

export const {
  RoomProvider,
  useStorage,
  useMutation,
  useOthers,
  useSelf,
  useStatus,
  useErrorListener,
  useUpdateMyPresence
} = createRoomContext<Presence, Storage>(client);
