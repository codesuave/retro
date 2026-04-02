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

export type Storage = {
  notes: LiveList<LiveObject<RetroNote>>;
  timer: LiveObject<RetroTimer>;
  title: LiveObject<{ value: string }>;
  theme: LiveObject<{ id: string }>;
  access: LiveObject<{ authorId: string; admins: string[]; coAuthors?: string[] }>;
  settings: LiveObject<{ sortByVotes: boolean }>;
};

const client = createClient({
  authEndpoint: async (room) => {
    const response = await fetch("/api/liveblocks-auth", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ room, user: loadProfile(room) })
    });

    if (!response.ok) {
      throw new Error("Liveblocks auth failed");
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
  useUpdateMyPresence
} = createRoomContext<Presence, Storage>(client);
