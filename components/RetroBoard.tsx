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
  retroThemes,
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
  useUpdateMyPresence,
  type CrewMember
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

type ThemeAtmosphereElement = {
  kind: "orb" | "ribbon" | "spark" | "flame";
  style: CSSProperties;
};

type ThemeAtmosphereConfig = {
  base: string;
  veil: string;
  elements: ThemeAtmosphereElement[];
};

const celebrationEmojis = ["🎉", "✨", "🌼", "🎆", "💥"];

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

type AmbientVoice = {
  oscillator: OscillatorNode;
  gain: GainNode;
};

type AmbientLoop = {
  padBus: GainNode;
  drumBus: GainNode;
  preFader: GainNode;
  filter: BiquadFilterNode;
  compressor: DynamicsCompressorNode;
  convolver: ConvolverNode;
  reverbGain: GainNode;
  timers: number[];
};

const lofiProgression = [
  { pad: [62, 65, 69, 72], bass: 38 },  // Dm7
  { pad: [55, 59, 62, 65], bass: 43 },  // G7
  { pad: [60, 64, 67, 71], bass: 36 },  // Cmaj7
  { pad: [57, 60, 64, 67], bass: 33 },  // Am7
];

function midiToFrequency(note: number) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

function createNoiseBuffer(context: AudioContext) {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = Math.random() * 2 - 1;
  }
  return buffer;
}

function stageThemeStyle(scene: ThemeAtmosphereConfig): CSSProperties {
  return {
    backgroundImage: `${scene.base}, ${scene.veil}`,
    backgroundBlendMode: "screen, normal"
  } as CSSProperties;
}

// FM synthesis Rhodes electric piano — modulator at 1:1 ratio gives the
// characteristic bell transient that decays into a warm sine sustain.
function scheduleLofiPad(
  ctx: AudioContext,
  dest: AudioNode,
  notes: number[],
  when: number,
  duration: number,
  velocity = 1
) {
  notes.forEach((midi, i) => {
    const freq = midiToFrequency(midi);
    const vel = (i === 0 ? 0.055 : 0.038) * velocity;

    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const modDepth = ctx.createGain();
    const envGain = ctx.createGain();

    carrier.type = "sine";
    modulator.type = "sine";
    carrier.frequency.value = freq;
    modulator.frequency.value = freq; // 1:1 ratio = Rhodes character

    // Modulation index falls from high→low: bright attack, warm sustain
    const modIdx = freq * 1.1;
    modDepth.gain.setValueAtTime(modIdx, when);
    modDepth.gain.exponentialRampToValueAtTime(modIdx * 0.07, when + 0.16);
    modDepth.gain.exponentialRampToValueAtTime(modIdx * 0.012, when + duration);

    // Amplitude: fast attack, sustain, long tail
    envGain.gain.setValueAtTime(0.0001, when);
    envGain.gain.linearRampToValueAtTime(vel, when + 0.012);
    envGain.gain.exponentialRampToValueAtTime(vel * 0.58, when + 0.22);
    envGain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    modulator.connect(modDepth);
    modDepth.connect(carrier.frequency); // FM modulation
    carrier.connect(envGain);
    envGain.connect(dest);

    modulator.start(when);
    carrier.start(when);
    modulator.stop(when + duration + 0.1);
    carrier.stop(when + duration + 0.1);
    modulator.onended = () => { modulator.disconnect(); modDepth.disconnect(); };
    carrier.onended = () => { carrier.disconnect(); envGain.disconnect(); };
  });
}

function scheduleLofiSub(
  ctx: AudioContext,
  dest: AudioNode,
  midi: number,
  when: number,
  velocity = 1
) {
  // Sub sine + very faint octave-up harmonic for body
  [0, 12].forEach((octShift, i) => {
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = midiToFrequency(midi + octShift);
    filt.type = "lowpass";
    filt.frequency.value = i === 0 ? 280 : 600;
    filt.Q.value = 0.6;
    const peak = i === 0 ? 0.20 * velocity : 0.05 * velocity;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + 0.04);
    g.gain.exponentialRampToValueAtTime(peak * 0.38, when + 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 1.35);
    osc.connect(filt);
    filt.connect(g);
    g.connect(dest);
    osc.start(when);
    osc.stop(when + 1.45);
    osc.onended = () => { osc.disconnect(); filt.disconnect(); g.disconnect(); };
  });
}

function scheduleLofiKick(ctx: AudioContext, dest: AudioNode, when: number) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(130, when);
  osc.frequency.exponentialRampToValueAtTime(44, when + 0.09);
  g.gain.setValueAtTime(0.6, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.36);
  osc.connect(g);
  g.connect(dest);
  osc.start(when);
  osc.stop(when + 0.40);
  osc.onended = () => { osc.disconnect(); g.disconnect(); };
}

function scheduleLofiSnare(
  ctx: AudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  when: number,
  accent = false
) {
  const src = ctx.createBufferSource();
  const hp = ctx.createBiquadFilter();
  const lp = ctx.createBiquadFilter();
  const g = ctx.createGain();
  src.buffer = noiseBuffer;
  hp.type = "highpass";
  hp.frequency.value = 900;
  lp.type = "lowpass";
  lp.frequency.value = 4500;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(accent ? 0.016 : 0.009, when + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.12);
  src.connect(hp);
  hp.connect(lp);
  lp.connect(g);
  g.connect(dest);
  src.start(when);
  src.stop(when + 0.14);
  src.onended = () => { src.disconnect(); hp.disconnect(); lp.disconnect(); g.disconnect(); };
}

function scheduleLofiHat(
  ctx: AudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  when: number,
  open = false
) {
  const src = ctx.createBufferSource();
  const hp = ctx.createBiquadFilter();
  const g = ctx.createGain();
  src.buffer = noiseBuffer;
  hp.type = "highpass";
  hp.frequency.value = 8000;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.linearRampToValueAtTime(open ? 0.005 : 0.003, when + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, when + (open ? 0.14 : 0.055));
  src.connect(hp);
  hp.connect(g);
  g.connect(dest);
  src.start(when);
  src.stop(when + (open ? 0.16 : 0.07));
  src.onended = () => { src.disconnect(); hp.disconnect(); g.disconnect(); };
}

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
    settings: new LiveObject({ sortByVotes: normalizedSnapshot.settings.sortByVotes }),
    crew: new LiveObject({})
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
  const storedCrew = useStorage((root) => {
    if (!root.crew) return {} as Record<string, CrewMember>;
    return root.crew as unknown as Record<string, CrewMember>;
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
  const reactionCountsRef = useRef<Map<string, number> | null>(null);
  const [isDeletingBoard, setIsDeletingBoard] = useState(false);
  const [isMusicMuted, setIsMusicMuted] = useState(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const musicNodesRef = useRef<AmbientLoop | null>(null);
  const prevRemainingRef = useRef<number | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    updateMyPresence({
      userId: profile.id,
      name: profile.name || "Guest",
      avatar: profile.avatar,
      color: profile.color
    });
  }, [profile, updateMyPresence]);

  const registerInCrew = useMutation(({ storage }, member: CrewMember & { id: string }) => {
    const crew = storage.get("crew");
    crew.set(member.id, { name: member.name, avatar: member.avatar, color: member.color });
  }, []);

  // storedCrew is null while Liveblocks storage hasn't loaded yet.
  // Only register once storage snapshot is available (getStorageSnapshot !== null).
  const storageReady = storedCrew !== null;
  useEffect(() => {
    if (!storageReady || !profile.id || !profile.name) return;
    registerInCrew({
      id: profile.id,
      name: profile.name || "Guest",
      avatar: profile.avatar,
      color: profile.color
    });
  }, [storageReady, profile, registerInCrew]);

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
  const otherParticipants = useMemo(
    () => participants.filter((entry) => entry.id !== authorId),
    [participants, authorId]
  );

  // All crew who have ever been in the room, merged with live online status
  const onlineIds = useMemo(() => new Set(participants.map((p) => p.id)), [participants]);
  const allCrew = useMemo(() => {
    const entries: Array<CrewMember & { id: string; online: boolean; isSelf: boolean }> = [];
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
        ownerAvatar?: string;
        ownerColor?: string;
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
      const AudioContextCtor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return null;
      audioContextRef.current = new AudioContextCtor();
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

  const playJazzPreview = useCallback(async () => {
    const context = await ensureAudioContext();
    if (!context) return;
    const previewGain = context.createGain();
    previewGain.gain.value = 0.18;
    previewGain.connect(context.destination);
    scheduleLofiPad(context, previewGain, [60, 64, 67, 71], context.currentTime, 1.4, 1);
    window.setTimeout(() => previewGain.disconnect(), 1600);
  }, [ensureAudioContext]);

  const stopAmbient = useCallback(() => {
    if (!musicNodesRef.current) return;
    musicNodesRef.current.timers.forEach((id) => window.clearInterval(id));
    musicNodesRef.current.padBus.disconnect();
    musicNodesRef.current.drumBus.disconnect();
    musicNodesRef.current.preFader.disconnect();
    musicNodesRef.current.convolver.disconnect();
    musicNodesRef.current.reverbGain.disconnect();
    musicNodesRef.current.filter.disconnect();
    musicNodesRef.current.compressor.disconnect();
    musicNodesRef.current = null;
  }, []);

  const startAmbient = useCallback(async () => {
    const context = await ensureAudioContext();
    if (!context || musicNodesRef.current) return;

    // padBus  → reverb send + dry → preFader → filter → compressor → out
    // drumBus → dry only          → preFader
    // Keeping drums out of the convolver prevents hi-hat noise building into hiss.
    const padBus = context.createGain();
    padBus.gain.value = 0.11;
    const drumBus = context.createGain();
    drumBus.gain.value = 0.11;
    const preFader = context.createGain();
    preFader.gain.value = 1;

    // Tape warmth — soft waveshaper saturation on the full mix
    const saturator = context.createWaveShaper();
    const satCurve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      satCurve[i] = (Math.PI + 10) * x / (Math.PI + 10 * Math.abs(x));
    }
    saturator.curve = satCurve;
    saturator.oversample = "2x";

    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 3000;
    filter.Q.value = 0.22;

    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 12;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    // Convolution reverb on pads/bass only (not drums)
    const convolver = context.createConvolver();
    const irLen = Math.floor(context.sampleRate * 1.8);
    const irBuf = context.createBuffer(2, irLen, context.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = irBuf.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.6);
      }
    }
    convolver.buffer = irBuf;
    const reverbGain = context.createGain();
    reverbGain.gain.value = 0.28;

    // Routing:
    //   padBus  → preFader               (dry pads)
    //   padBus  → convolver → reverbGain → preFader  (wet reverb on pads only)
    //   drumBus → preFader               (dry drums, no reverb)
    //   preFader → saturator → filter → compressor → destination
    padBus.connect(preFader);
    padBus.connect(convolver);
    convolver.connect(reverbGain);
    reverbGain.connect(preFader);
    drumBus.connect(preFader);
    preFader.connect(saturator);
    saturator.connect(filter);
    filter.connect(compressor);
    compressor.connect(context.destination);

    const noiseBuffer = createNoiseBuffer(context);
    const bpm = 74;
    const beatMs = 60000 / bpm;
    const beatSec = 60 / bpm;
    let beatIndex = 0;
    let barIndex = 0;

    const playBeat = () => {
      const step = lofiProgression[barIndex] ?? lofiProgression[0];
      const beat = beatIndex % 4;
      const now = context.currentTime;

      // Drums → drumBus (dry, no reverb noise buildup)
      scheduleLofiHat(context, drumBus, noiseBuffer, now);
      scheduleLofiHat(context, drumBus, noiseBuffer, now + beatSec * 0.55);

      if (beat === 0) {
        scheduleLofiKick(context, drumBus, now);
        scheduleLofiPad(context, padBus, step.pad, now, beatSec * 3.2, 1);
        scheduleLofiSub(context, padBus, step.bass, now, 1);
      } else if (beat === 1) {
        scheduleLofiSnare(context, drumBus, noiseBuffer, now);
        scheduleLofiHat(context, drumBus, noiseBuffer, now, true);
      } else if (beat === 2) {
        // Ghost kick on 3
        const gOsc = context.createOscillator();
        const gGain = context.createGain();
        gOsc.type = "sine";
        gOsc.frequency.setValueAtTime(100, now);
        gOsc.frequency.exponentialRampToValueAtTime(44, now + 0.07);
        gGain.gain.setValueAtTime(0.28, now);
        gGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        gOsc.connect(gGain);
        gGain.connect(drumBus);
        gOsc.start(now);
        gOsc.stop(now + 0.32);
        gOsc.onended = () => { gOsc.disconnect(); gGain.disconnect(); };
        scheduleLofiPad(context, padBus, step.pad, now, beatSec * 1.6, 0.52);
      } else {
        scheduleLofiSnare(context, drumBus, noiseBuffer, now, true);
      }

      beatIndex = (beatIndex + 1) % 4;
      if (beatIndex === 0) {
        barIndex = (barIndex + 1) % lofiProgression.length;
      }
    };

    playBeat();
    const grooveTimer = window.setInterval(playBeat, beatMs);

    musicNodesRef.current = { padBus, drumBus, preFader, filter, compressor, convolver, reverbGain, timers: [grooveTimer] };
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

  const triggerCelebration = useCallback((emoji?: string, burstCount = 32) => {
    const bursts: CelebrationBurst[] = Array.from({ length: burstCount }).map(() => {
      const drift = (Math.random() - 0.5) * 240;
      const rise = -(Math.random() * 220 + 180);
      return {
        id: createId(),
        emoji: emoji ?? celebrationEmojis[Math.floor(Math.random() * celebrationEmojis.length)] ?? "🎉",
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
  }, []);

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
    if (!notes) return;
    const nextCounts = new Map<string, number>();
    notes.forEach((note) => {
      if (note.category === "action") return;
      Object.entries(countReactions(normalizeReactions(note))).forEach(([sticker, count]) => {
        nextCounts.set(`${note.id}::${sticker}`, count);
      });
    });

    const previousCounts = reactionCountsRef.current;
    reactionCountsRef.current = nextCounts;
    if (!previousCounts) return;

    for (const [key, count] of nextCounts.entries()) {
      const previous = previousCounts.get(key) ?? 0;
      if (count > previous) {
        const sticker = key.split("::")[1];
        if (sticker) {
          triggerCelebration(sticker, 28);
        }
        break;
      }
    }
  }, [notes, triggerCelebration]);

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

  const safeTitleValue = titleValue ?? "";
  const displayedBoardTitle = safeTitleValue.trim() || boardTitle || titleFromSlug(slug);
  const normalizedTitleDraft = titleDraft.trim().slice(0, 60);
  const canSaveTitle =
    canManageBoard &&
    normalizedTitleDraft.length > 0 &&
    normalizedTitleDraft !== safeTitleValue;

  const handleThemeChange = (nextThemeId: string) => {
    if (!canChangeTheme || nextThemeId === theme.id) return;
    updateTheme(nextThemeId);
    setShowThemeMenu(false);
    setBoardStatus("Theme updated");
    window.setTimeout(() => setBoardStatus(""), 1800);
  };

  const handleTitleSubmit = () => {
    if (!canManageBoard) return;
    const nextTitle = normalizedTitleDraft || displayedBoardTitle;
    updateTitle(nextTitle);
    setTitleDraft(nextTitle);
    setIsTitleEditing(false);
  };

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
  const themeScene = themeAtmospheres[theme.id] ?? themeAtmospheres.garden;

  return (
    <div
      className="retro-board-stage relative isolate min-h-screen overflow-hidden px-4 py-6 sm:px-6 sm:py-8 lg:py-10"
      style={stageThemeStyle(themeScene)}
    >
      <ThemeAtmosphere themeId={theme.id} />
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
      <div className="relative z-10 mx-auto flex max-w-[96rem] flex-col gap-6 sm:gap-8">
        <header className="glass-panel relative z-30 overflow-visible p-4 sm:p-5">
          <div className="space-y-4">
            <Link href="/" className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-500">
              Retro Bloom
            </Link>
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <h1 className="min-w-0 flex-1 text-xl font-display text-slate-900 sm:text-3xl">
                {displayedBoardTitle}
              </h1>
              <span className="chip">Board code: {slug}</span>
              <span className="chip">Theme: {theme.name}</span>
              <span className="chip">{participants.length} live now</span>
            </div>
            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              <span className="chip">{boardStats.noteCount} notes</span>
              <span className="chip">{boardStats.openActionCount} open actions</span>
              <span className="chip">{boardStats.completedActionCount} planted</span>
              {boardStats.carriedActionCount ? (
                <span className="chip">{boardStats.carriedActionCount} carried over</span>
              ) : null}
              {boardStatus ? <span className="chip">{boardStatus}</span> : null}
              {archiveStatus ? <span className="chip">{archiveStatus}</span> : null}
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(16rem,0.92fr)] xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.98fr)_17rem]">
          <div className="rounded-3xl border border-white/70 bg-white/60 p-3 shadow-sm lg:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-start-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-display text-slate-900">Crew in bloom</h3>
              </div>
              <span className="chip">{onlineIds.size} online</span>
            </div>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible md:pb-0">
              {allCrew.length ? (
                allCrew.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex min-w-fit shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 md:shrink ${
                      entry.online
                        ? "border-white/70 bg-white/75"
                        : "border-white/40 bg-white/40 opacity-60"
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
                      <span className="whitespace-nowrap text-sm font-semibold text-slate-800">
                        {entry.name}
                        {entry.isSelf ? " (you)" : ""}
                      </span>
                    </span>
                    <span className="text-[10px] uppercase tracking-[0.2em] text-slate-400">
                      {entry.id === authorId ? "Creator" : admins.includes(entry.id) ? "Admin" : "Crew"}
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
                className="rounded-full border border-white/70 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-slate-600"
              >
                {showAvatarPicker ? "Hide avatar tools" : "Customize avatar"}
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
                className={`mt-2 flex flex-wrap items-center justify-between gap-2 ${isTimerRunning ? "animate-pulseGlow" : ""}`}
              >
                <span className="text-2xl font-display text-slate-900">{timerDisplay}</span>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
                    {Math.ceil(displayRemainingMs / 60000)} min
                  </span>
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
              <div className="mt-2 h-2 w-full rounded-full bg-white/70">
                <div
                  className="h-full rounded-full bg-slate-900 transition-all duration-700 ease-out"
                  style={{ width: `${progress * 100}%` }}
                />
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
                      isTimerRunning ? stopTimer() : startTimer(profile.id, selfConnectionId);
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
                  {isTimerRunning ? "Stop" : "Start"}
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
                    {showThemeMenu ? (
                      <div className="absolute left-0 right-0 z-30 mt-2 rounded-2xl border border-white/80 bg-white/95 p-1.5 shadow-xl backdrop-blur">
                        <div role="listbox" aria-label="Choose theme" className="max-h-72 overflow-y-auto">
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
                    ) : null}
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

          {isAuthor && showAccess ? (
            <div className="rounded-3xl border border-white/70 bg-white/70 p-3 shadow-sm">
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

        <section className="relative z-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {categoryOrder.map((category) => {
            const meta = theme.categories[category];
            const noteList = notesByCategory[category];
            const isHighlighted = recentCategory === category;

            return (
              <div
                key={category}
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
                      <span className={`h-3 w-3 rounded-full ${meta.accent}`} />
                    </div>
                  </div>
                  <p className="text-sm text-slate-600">{meta.vibe}</p>
                </div>

                <div className="rounded-2xl border border-white/70 bg-white/80 p-3.5 shadow-sm sm:p-4">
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
                    value={drafts[category]}
                    onChange={(event) => handleDraftChange(category, event.target.value)}
                    placeholder={
                      category === "action"
                        ? "Name a concrete improvement. It starts assigned to you, and you can reassign it below."
                        : "Type a thought, a story, or a small win..."
                    }
                    className="mt-3 min-h-[120px] w-full resize-none rounded-xl border border-white/60 bg-white/90 px-4 py-3 text-[15px] leading-6 text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-200"
                  />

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
                      onClick={() => handleAddNote(category)}
                      className="w-full rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-white shadow-sm transition hover:-translate-y-0.5 sm:w-auto"
                    >
                      {meta.cta}
                    </button>
                  </div>
                </div>

                <div className="flex flex-1 flex-col gap-3">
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
                          participants={participants}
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
  onUpdateText: (noteId: string, text: string) => void;
  onUpdateActionDetails: (
    noteId: string,
    payload: {
      ownerId?: string;
      ownerName?: string;
      ownerAvatar?: string;
      ownerColor?: string;
      actionStatus?: ActionStatus;
    }
  ) => void;
  onToggleComplete: (noteId: string) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState(note.text);
  const [showReactions, setShowReactions] = useState(false);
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

  const assignOwner = (id: string, name: string, avatar: string, color: string) => {
    onUpdateActionDetails(note.id, { ownerId: id, ownerName: name, ownerAvatar: avatar, ownerColor: color });
    setShowOwnerPicker(false);
    setCustomOwnerDraft("");
  };

  const assignCustomOwner = () => {
    const name = customOwnerDraft.trim();
    if (!name) return;
    onUpdateActionDetails(note.id, { ownerId: "", ownerName: name, ownerAvatar: "", ownerColor: "" });
    setShowOwnerPicker(false);
    setCustomOwnerDraft("");
  };

  const clearOwner = () => {
    onUpdateActionDetails(note.id, { ownerId: "", ownerName: "", ownerAvatar: "", ownerColor: "" });
  };

  return (
    <div className={`note-card p-4${showOwnerPicker ? " relative z-10" : ""}`}>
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
              <div className="absolute left-0 right-0 top-full z-50 mt-1 rounded-2xl border border-white/70 bg-white/95 shadow-bloom backdrop-blur-sm p-2">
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
