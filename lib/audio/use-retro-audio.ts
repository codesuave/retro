"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createRetroAudioController, type PlaybackStatus } from "./retro-audio";

type Controller = ReturnType<typeof createRetroAudioController>;

export function useRetroAudio() {
  const controller = useRef<Controller | null>(null);
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>("idle");
  useEffect(() => {
    // One decoded copy per mounted board; failed loads can be retried on the next gesture.
    const decoded = new Map<string, Promise<AudioBuffer>>();
    const instance = createRetroAudioController({
      createContext: () => {
        const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        return Audio ? new Audio() : null;
      },
      loadBuffer: (context, url) => {
        let result = decoded.get(url);
        if (!result) {
          result = fetch(url).then(response => {
            if (!response.ok) throw new Error("Music could not load");
            return response.arrayBuffer();
          }).then(bytes => context.decodeAudioData(bytes));
          decoded.set(url, result);
          void result.catch(() => decoded.delete(url));
        }
        return result;
      },
      onStatus: setPlaybackStatus
    });
    controller.current = instance;
    const visibility = () => instance.setVisible(!document.hidden);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      controller.current = null;
      document.removeEventListener("visibilitychange", visibility);
      instance.dispose(); decoded.clear();
    };
  }, []);
  const ensureAudioContext = useCallback(() => controller.current?.ensureAudioContext() ?? Promise.resolve(null), []);
  const startAmbient = useCallback(() => controller.current?.startAmbient() ?? Promise.resolve(), []);
  const stopAmbient = useCallback(() => controller.current?.stopAmbient(), []);
  const playJazzPreview = useCallback(() => controller.current?.playJazzPreview() ?? Promise.resolve(), []);
  const playTing = useCallback(() => controller.current?.playTing() ?? Promise.resolve(), []);
  return { ensureAudioContext, startAmbient, stopAmbient, playJazzPreview, playTing, playbackStatus };
}
