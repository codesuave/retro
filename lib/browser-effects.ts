"use client";

// Share browser listeners across cards instead of registering one DOM listener
// for every reaction surface. Read the live values before starting any effect.
const listeners = new Set<() => void>();
let motionPreference: MediaQueryList | undefined;

function getMotionPreference() {
  return motionPreference ??= window.matchMedia("(prefers-reduced-motion: reduce)");
}

export function isDocumentVisible() {
  return typeof document !== "undefined" && document.visibilityState !== "hidden";
}

export function canAnimateDecorations() {
  return isDocumentVisible() && !getMotionPreference().matches;
}

function notify() {
  document.documentElement.classList.toggle("retro-page-hidden", !isDocumentVisible());
  listeners.forEach(listener => listener());
}

export function subscribeBrowserEffects(listener: () => void) {
  if (listeners.size === 0) {
    document.documentElement.classList.toggle("retro-page-hidden", !isDocumentVisible());
    document.addEventListener("visibilitychange", notify);
    getMotionPreference().addEventListener("change", notify);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      document.removeEventListener("visibilitychange", notify);
      motionPreference?.removeEventListener("change", notify);
    }
  };
}
