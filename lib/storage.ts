import { RetroBoard, titleFromSlug } from "./retro";

const nameKey = "retro-name";

function boardKey(slug: string) {
  return `retro-board:${slug}`;
}

export function loadName(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(nameKey) ?? "";
}

export function saveName(name: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(nameKey, name);
}

export function loadBoard(slug: string): RetroBoard {
  if (typeof window === "undefined") {
    return { slug, title: titleFromSlug(slug), notes: [] };
  }
  const stored = window.localStorage.getItem(boardKey(slug));
  if (!stored) {
    return { slug, title: titleFromSlug(slug), notes: [] };
  }

  try {
    const parsed = JSON.parse(stored) as RetroBoard;
    return {
      slug,
      title: parsed.title || titleFromSlug(slug),
      notes: Array.isArray(parsed.notes) ? parsed.notes : []
    };
  } catch {
    return { slug, title: titleFromSlug(slug), notes: [] };
  }
}

export function saveBoard(board: RetroBoard) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(boardKey(board.slug), JSON.stringify(board));
}

export function subscribeToBoard(slug: string, onUpdate: (board: RetroBoard) => void) {
  if (typeof window === "undefined") return () => {};
  const key = boardKey(slug);
  const handler = (event: StorageEvent) => {
    if (event.key !== key || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as RetroBoard;
      onUpdate({
        slug,
        title: parsed.title || titleFromSlug(slug),
        notes: Array.isArray(parsed.notes) ? parsed.notes : []
      });
    } catch {
      return;
    }
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
}
