/** Coalesces notifications without dropping hints received during an active request. */
export function createSnapshotRefresh<T>(options: {
  load: () => Promise<T>;
  accept: (snapshot: T) => void;
  needsRefresh: () => boolean;
  isActive: () => boolean;
  onError: (error: unknown) => void;
  retryDelay?: number;
}) {
  let inFlight: Promise<void> | undefined;
  let requested = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  const refresh = (): Promise<void> => {
    if (!options.isActive()) return Promise.resolve();
    requested = true;
    if (inFlight) return inFlight;
    clearTimeout(retry);
    const task = (async () => {
      for (let attempt = 0; attempt < 3 && options.isActive(); attempt++) {
        requested = false;
        const next = await options.load();
        if (!options.isActive()) return;
        options.accept(next);
        failures = 0;
        if (!requested && !options.needsRefresh()) break;
      }
    })().catch((error: unknown) => {
      failures++;
      requested = true;
      throw error;
    });
    inFlight = task.finally(() => {
      inFlight = undefined;
      if (options.isActive() && (requested || options.needsRefresh())) {
        retry = setTimeout(() => { void refresh().catch(options.onError); }, Math.min(8000, (options.retryDelay ?? 250) * 2 ** Math.min(failures, 5)));
      }
    });
    return inFlight;
  };
  return { refresh, cancel: () => { clearTimeout(retry); requested = false; } };
}
