"use client";

import { useEffect, useRef } from "react";
import { canAnimateDecorations, subscribeBrowserEffects } from "@/lib/browser-effects";
import { cardStampLabels, dissatisfactionStickerOptions, reactionLabels, type RetroNote } from "@/lib/retro";

const theaterMarkup = `${Array.from({ length: 48 }, () => '<span class="reaction-theater-emoji" data-flight="positive"></span>').join("")}
<span class="reaction-theater-hero"></span><div class="reaction-theater-caption"></div>`;

export default function ReactionTheater({ notes }: { notes: RetroNote[] }) {
  const stage = useRef<HTMLDivElement>(null);
  const previous = useRef(notes);
  const cleanupTimer = useRef<number | undefined>(undefined);
  const last = useRef({ tone: "", at: 0 });
  useEffect(() => {
    const node = stage.current;
    const stop = () => {
      window.clearTimeout(cleanupTimer.current);
      node?.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
      node?.replaceChildren();
    };
    const unsubscribe = subscribeBrowserEffects(() => {
      if (!canAnimateDecorations()) stop();
    });
    return () => { unsubscribe(); stop(); };
  }, []);
  useEffect(() => {
    const old = new Map(previous.current.map(note => [note.id, note.reactions]));
    previous.current = notes;
    let event: { emoji: string; note: RetroNote } | undefined;
    for (const note of notes) {
      if (!old.has(note.id)) continue;
      const added = Object.entries(note.reactions ?? {}).find(([emoji, users]) => users.some(user => !(old.get(note.id)?.[emoji] ?? []).includes(user)));
      if (added) { event = { emoji: added[0], note }; break; }
    }
    if (!event || !canAnimateDecorations()) return;
    const tone = dissatisfactionStickerOptions.includes(event.emoji) || event.emoji === "stamp:needs-work" ? "negative" : "positive";
    if (last.current.tone === tone && performance.now() - last.current.at < 1200) return;
    last.current = { tone, at: performance.now() };
    const node = stage.current;
    if (!node) return;
    window.clearTimeout(cleanupTimer.current);
    node.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
    // Only static decorations use HTML; user-facing text below uses textContent.
    node.innerHTML = theaterMarkup;
    node.dataset.tone = tone;
    const caption = node.querySelector(".reaction-theater-caption");
    if (caption) caption.textContent = `${reactionLabels[event.emoji] ?? cardStampLabels[event.emoji] ?? "Reaction"} · ${event.note.text.slice(0, 80)}`;
    const fade = (element: Element, duration: number, delay = 0, peak = 1) => element.animate([
      { opacity: 0 }, { opacity: peak, offset: 0.12 }, { opacity: peak, offset: 0.65 }, { opacity: 0 }
    ], { duration, delay, easing: "linear" });
    const glyph = event.emoji.startsWith("stamp:") ? ({ "stamp:love": "💜", "stamp:idea": "💡", "stamp:discuss": "💬", "stamp:needs-work": "😤" }[event.emoji] ?? "✨") : event.emoji;
    const width = window.innerWidth;
    const height = window.innerHeight;
    node.querySelectorAll<HTMLElement>("[data-flight]").forEach((element, index) => {
      element.dataset.flight = tone;
      element.textContent = tone === "positive" && index % 5 === 0 ? "✨" : glyph;
      const depth = index % 3;
      element.style.fontSize = `${[28, 46, 72][depth]}px`;
      element.style.zIndex = String(depth);
      const duration = 2100 + index % 5 * 140;
      const delay = index % 8 * 45;
      const startX = tone === "positive" ? width * (0.3 + index % 7 / 15) : width * ((index * 0.61803398875) % 1);
      const startY = tone === "positive" ? height + 70 : -110;
      const spread = (index % 13 - 6) * width / 13;
      const spin = (index % 2 ? 1 : -1) * (90 + index % 4 * 60);
      const frames = Array.from({ length: 13 }, (_, step) => {
        const t = step / 12;
        const x = tone === "positive" ? startX + spread * t : startX + Math.sin(t * Math.PI * 2 + index) * (22 + depth * 12);
        const y = tone === "positive" ? startY - (height * (1.9 + index % 4 * 0.15)) * t + height * 1.65 * t * t : startY + (height + 220) * t * t;
        return { transform: `translate3d(${x}px, ${y}px, 0) rotate(${spin * t}deg) scale(${0.7 + depth * 0.15 + Math.sin(t * Math.PI) * 0.2})` };
      });
      element.animate(frames, { duration, delay, easing: "linear" });
      fade(element, duration, delay, depth === 0 ? 0.65 : 1);
    });
    const hero = node.querySelector(".reaction-theater-hero");
    if (hero) {
      hero.textContent = glyph;
      fade(hero, 1000);
      hero.animate([{ transform: "translate(-50%, -50%) scale(0.65) rotate(-12deg)" }, { transform: "translate(-50%, -50%) scale(1.15) rotate(8deg)", offset: 0.35 }, { transform: "translate(-50%, -65%) scale(0.95) rotate(0deg)" }], { duration: 1000, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
    }
    if (caption) fade(caption, 2400);
    cleanupTimer.current = window.setTimeout(() => node.replaceChildren(), 3200);
  }, [notes]);
  return <div ref={stage} className="reaction-theater" aria-hidden="true" />;
}
