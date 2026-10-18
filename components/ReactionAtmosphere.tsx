"use client";

import { useEffect, useRef } from "react";
import { canAnimateDecorations, subscribeBrowserEffects } from "@/lib/browser-effects";
import { dissatisfactionStickerOptions, type RetroNote } from "@/lib/retro";

const atmosphereMarkup = `<span class="reaction-halo" data-kind="halo"></span>
<svg viewBox="0 0 160 160" fill="none">
<circle data-kind="ring" cx="80" cy="80" r="27" stroke="currentColor" stroke-width="1.5" />
<circle data-kind="ring" cx="80" cy="80" r="34" stroke="currentColor" stroke-width="0.75" stroke-dasharray="2 7" />
${Array.from({ length: 12 }, (_, index) => {
  const angle = index * Math.PI * 2 / 12;
  const x = 80 + Math.cos(angle) * 18;
  const y = 80 + Math.sin(angle) * 18;
  return `<g><path data-particle="positive" d="M ${x} ${y - 4} L ${x + 3} ${y} L ${x} ${y + 4} L ${x - 3} ${y} Z" fill="${index % 2 ? "#fbbf24" : "currentColor"}" />
  <path data-particle="negative" d="M ${x} ${y - 4} Q ${x + 5} ${y + 3} ${x} ${y + 5} Q ${x - 5} ${y + 3} ${x} ${y - 4}" fill="currentColor" /></g>`;
}).join("")}</svg>`;

export default function ReactionAtmosphere({ note }: { note: RetroNote }) {
  const surface = useRef<HTMLDivElement>(null);
  const previous = useRef(note.reactions);
  const cleanupTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const node = surface.current;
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
    const prior = previous.current;
    previous.current = note.reactions;
    const added = Object.entries(note.reactions ?? {}).find(([emoji, users]) => users.some(id => !(prior?.[emoji] ?? []).includes(id)));
    const removed = Object.entries(prior ?? {}).some(([emoji, users]) => users.some(id => !(note.reactions?.[emoji] ?? []).includes(id)));
    if (!added && removed) {
      window.clearTimeout(cleanupTimer.current);
      surface.current?.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
      surface.current?.replaceChildren();
    }
    if (!added || !canAnimateDecorations()) return;
    const bounds = surface.current?.parentElement?.getBoundingClientRect();
    if (!bounds || bounds.bottom < 0 || bounds.top > window.innerHeight || bounds.right < 0 || bounds.left > window.innerWidth) return;
    const node = surface.current;
    if (!node) return;
    node.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
    window.clearTimeout(cleanupTimer.current);
    // This template is entirely static, with no card content or user input.
    node.innerHTML = atmosphereMarkup;
    const card = node.parentElement;
    const trigger = Array.from(card?.querySelectorAll<HTMLButtonElement>("[data-reaction-key]") ?? []).find(button => button.dataset.reactionKey === added[0]);
    if (card && trigger) {
      const bounds = card.getBoundingClientRect();
      const target = trigger.getBoundingClientRect();
      node.style.left = `${target.left - bounds.left + target.width / 2 - 80}px`;
      node.style.top = `${target.top - bounds.top + target.height / 2 - 80}px`;
      node.style.right = "auto";
    }
    const negative = dissatisfactionStickerOptions.includes(added[0]) || added[0] === "stamp:needs-work";
    node.dataset.tone = negative ? "negative" : "positive";
    const timing = { duration: 650, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "none" as const };
    node.querySelectorAll<HTMLElement | SVGElement>('[data-kind="halo"], [data-kind="ring"]').forEach((element, index) => {
      element.animate([{ opacity: 0, transform: "scale(0.95)" }, { opacity: 0.5, offset: 0.15 }, { opacity: 0, transform: `scale(${1.4 + index * 0.25})` }], timing);
    });
    node.querySelectorAll<SVGElement>(`[data-particle="${negative ? "negative" : "positive"}"]`).forEach((element, index) => {
      const angle = index * Math.PI * 2 / 12;
      const x = negative ? Math.sin(angle) * 28 : Math.cos(angle) * 46;
      const y = negative ? 24 + index * 3 : Math.sin(angle) * 46;
      element.animate([{ opacity: 0, transform: "translate(0px, 0px) scale(0.95)" }, { opacity: 0.9, offset: 0.15 }, { opacity: 0, transform: `translate(${x}px, ${y}px) rotate(${negative ? 12 : 55}deg) scale(0.95)` }], { ...timing, delay: index % 3 * 25 });
    });
    cleanupTimer.current = window.setTimeout(() => node.replaceChildren(), 750);
  }, [note.reactions]);
  return <div ref={surface} className="reaction-atmosphere" aria-hidden="true" />;
}
