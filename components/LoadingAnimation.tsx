"use client";

import { useEffect, useRef, useState } from "react";
import type { AnimationItem } from "lottie-web";

/** The supplied illustration is loaded only while an operation is pending. */
export default function LoadingAnimation({
  label = "Loading…",
  compact = false,
  reducedMotion = false,
  className = ""
}: {
  label?: string;
  compact?: boolean;
  reducedMotion?: boolean;
  className?: string;
}) {
  const container = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const controller = new AbortController();
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let active = true;
    let animation: AnimationItem | undefined;
    const syncPlayback = () => {
      if (!animation) return;
      if (reducedMotion || preference.matches) animation.goToAndStop(55, true);
      else if (document.hidden) animation.pause();
      else animation.play();
    };
    const onLoaded = () => {
      if (!active) return;
      setReady(true);
      syncPlayback();
    };
    preference.addEventListener("change", syncPlayback);
    document.addEventListener("visibilitychange", syncPlayback);
    void Promise.all([
      import("lottie-web"),
      fetch("/animations/loading.json", { signal: controller.signal }).then(response => {
        if (!response.ok) throw new Error("Loading illustration unavailable");
        return response.json();
      })
    ]).then(([module, animationData]) => {
      if (!active) return;
      animation = module.default.loadAnimation({
        container: node,
        renderer: "svg",
        loop: true,
        autoplay: false,
        animationData,
        rendererSettings: {
          // The original composition has large blank margins around its lettering.
          viewBoxSize: "585 345 760 445",
          preserveAspectRatio: "xMidYMid meet"
        }
      });
      animation.addEventListener("DOMLoaded", onLoaded);
      syncPlayback();
    }).catch(() => { /* The accessible text remains visible if the asset cannot load. */ });
    return () => {
      active = false;
      controller.abort();
      preference.removeEventListener("change", syncPlayback);
      document.removeEventListener("visibilitychange", syncPlayback);
      animation?.removeEventListener("DOMLoaded", onLoaded);
      animation?.destroy();
    };
  }, [reducedMotion]);

  return (
    <span
      role="status"
      aria-live="polite"
      data-loading-animation={compact ? "compact" : "stage"}
      className={`${compact ? "inline-flex items-center justify-center gap-2" : "flex flex-col items-center justify-center gap-1"} ${className}`}
    >
      <span
        ref={container}
        aria-hidden="true"
        data-animation-ready={ready}
        className={`${compact ? "h-7 w-20" : "h-36 w-60"} shrink-0`}
      />
      <span>{label}</span>
    </span>
  );
}
