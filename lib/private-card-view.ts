import type { PrivateDraft } from './journey';
import type { RetroNote } from './retro';

// Published only on reveal; stable identity replaces the author's private copy.
export function reflectionNoteId(authorId: string, draftId: string) {
  return `reflection:${encodeURIComponent(authorId)}:${encodeURIComponent(draftId)}`;
}

export function ownUnrevealedDrafts<T extends PrivateDraft>(drafts: T[], notes: RetroNote[], authorId: string): T[] {
  const publicIds = new Set(notes.map(note => note.id));
  return drafts.filter(draft => !draft.revealed && !publicIds.has(draft.publicNoteId ?? reflectionNoteId(authorId, draft.id)));
}

export function otherPrivateCardCount(total: number, drafts: PrivateDraft[], category: 'well' | 'didnt') {
  return Math.max(0, total - drafts.filter(draft => draft.category === category && draft.submitted && draft.text.trim()).length);
}
