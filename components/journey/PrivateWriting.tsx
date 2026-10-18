'use client';

import { useEffect, useState } from 'react';
import type { useJourneyDrafts } from '@/lib/use-journey-drafts';
import { energyOptions, type RetroCategory, type RetroNote } from '@/lib/retro';

const subtitles: Record<RetroCategory, string> = {
  well: 'What went well',
  didnt: 'What didn’t go well',
  action: 'Action proposal',
};

export default function PrivateWriting({ category, label, submitLabel, store, reflections, allowAdd = true }: {
  category: RetroCategory;
  label: string;
  submitLabel: string;
  store: ReturnType<typeof useJourneyDrafts>;
  reflections: RetroNote[];
  allowAdd?: boolean;
}) {
  const visible = store.drafts.filter(draft => draft.category === category && !draft.revealed);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const { status, add } = store;
  const hasComposer = visible.some(draft => !draft.submitted);
  const submitCard = (id: string) => {
    const focused = document.activeElement;
    void store.submit(id).then(submitted => {
      if (!submitted) return;
      const next = add(category);
      requestAnimationFrame(() => {
        if (document.activeElement === focused || document.activeElement === document.body) document.getElementById(`draft-${next}`)?.focus({ preventScroll: true });
      });
    }).catch(() => {});
  };
  const deleteCard = (id: string) => {
    const focused = document.activeElement;
    setConfirmDelete(null);
    void store.remove(id).then(() => {
      const composer = store.drafts.find(draft => draft.category === category && !draft.submitted && !draft.revealed);
      requestAnimationFrame(() => {
        if (composer && (document.activeElement === focused || document.activeElement === document.body)) document.getElementById(`draft-${composer.id}`)?.focus({ preventScroll: true });
      });
    }).catch(() => {});
  };

  // Open with the familiar ready-to-type composer rather than an extra add prompt.
  useEffect(() => {
    if (allowAdd && status !== 'loading' && !hasComposer) add(category);
  }, [allowAdd, category, status, add, hasComposer]);

  return <div className="private-writing rounded-2xl border p-3.5 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">Add a card</span>
      <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500"><span aria-hidden="true">◈</span>Only you can see this</span>
    </div>

    <div className="mt-3 space-y-4">
      {visible.map((draft, index) => <div key={draft.id} data-private-draft={draft.id} data-card-state={draft.submitted ? 'submitted' : 'composer'} className={draft.submitted ? "private-draft-card rounded-2xl border p-3" : ""}>
        {visible.length > 1 && <label className="mb-2 block text-xs font-semibold text-slate-600" htmlFor={`draft-${draft.id}`}>{draft.submitted ? 'Your card' : subtitles[category]} · {index + 1}</label>}
        <textarea
          id={`draft-${draft.id}`}
          aria-label={`${label} private card ${index + 1}`}
          maxLength={4000}
          disabled={draft.deleting}
          value={draft.text}
          onChange={event => store.edit(draft.id, event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing && !draft.submitted && draft.text.trim()) {
              event.preventDefault(); submitCard(draft.id);
            }
          }}
          placeholder={category === 'well' ? 'Type a thought, a story, or a small win…' : category === 'didnt' ? 'Name a friction or obstacle worth improving…' : 'Name a small change we could try…'}
          rows={4}
          className="private-card-input min-h-[120px] w-full resize-none rounded-xl border border-white/60 bg-white/90 px-4 py-3 text-[15px] leading-6 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-200"
        />
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2" role="group" aria-label={`Tone for ${label} card ${index + 1}`}>
            {energyOptions.map(option => <button
              key={option.id}
              type="button"
              disabled={draft.deleting}
              aria-pressed={draft.energy === option.id}
              onClick={() => store.setEnergy(draft.id, option.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${draft.energy === option.id ? option.tone : 'bg-white/70 text-slate-500'}`}
            >{option.label}</button>)}
          </div>
          {!draft.submitted && <button
            type="button"
            disabled={!draft.text.trim() || Boolean(draft.conflict) || draft.saveState === 'submitting'}
            onClick={() => submitCard(draft.id)}
            className="w-full rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-white shadow-sm transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
          >{draft.saveState === 'submitting' ? 'Submitting…' : submitLabel}</button>}
          {draft.submitted && <button
            type="button"
            disabled={draft.deleting || draft.conflict || draft.frozen}
            onClick={() => setConfirmDelete(draft.id)}
            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium text-slate-500 transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-45"
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" /></svg>
            {draft.deleting ? 'Deleting…' : 'Delete card'}
          </button>}
        </div>
        {confirmDelete === draft.id && !draft.deleting && <div role="group" aria-label="Confirm card deletion" className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-rose-100 bg-rose-50/70 px-3 py-2 text-xs">
          <span className="mr-auto text-slate-600">Delete this submitted card?</span>
          <button type="button" className="min-h-9 rounded-full px-3 font-medium text-slate-600 hover:bg-white" onClick={() => setConfirmDelete(null)}>Cancel</button>
          <button type="button" className="min-h-9 rounded-full bg-rose-700 px-3 font-semibold text-white hover:bg-rose-800" onClick={() => deleteCard(draft.id)}>Delete</button>
        </div>}
        {draft.frozen && <p className="mt-1 text-xs text-slate-500">A saved copy is queued for reveal.</p>}
        {category === 'action' && reflections.length > 0 && <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-3 text-xs font-medium text-slate-600">Link reflections ({draft.linkedNoteIds.length})</summary>
          <div className="max-h-48 space-y-2 overflow-auto rounded-xl bg-slate-50 p-3">{reflections.map(note => <label key={note.id} className="flex min-h-11 items-start gap-2 text-xs leading-5 text-slate-700"><input type="checkbox" className="mt-1" checked={draft.linkedNoteIds.includes(note.id)} onChange={event => store.edit(draft.id, draft.text, event.target.checked ? [...draft.linkedNoteIds, note.id] : draft.linkedNoteIds.filter(id => id !== note.id))}/><span className="break-words">{note.text}</span></label>)}</div>
        </details>}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
          <span role="status" aria-live="polite">{draft.saveError || (draft.deleting ? 'Deleting…' : draft.saveState === 'saving' ? 'Saving…' : draft.saveState === 'submitting' ? 'Submitting…' : draft.submitted ? draft.text.trim() ? 'Submitted · waiting for reveal' : 'Empty card · excluded from reveal' : draft.saveState === 'saved' ? 'Saved privately' : '')}</span>
          <span>{draft.text.length}/4000</span>
        </div>
        {['error', 'offline', 'conflict'].includes(draft.saveState) && <button
          type="button"
          className="mt-2 min-h-9 rounded-full border border-slate-200 bg-white/80 px-3 py-1 text-xs font-semibold text-slate-600 transition hover:bg-white"
          onClick={() => { void (draft.conflict ? store.reloadVersion(draft.id) : store.retry(draft.id)).catch(() => {}); }}
        >{draft.conflict ? 'Reload latest' : 'Retry save'}</button>}
      </div>)}
    </div>

    {store.loadError && <div role="alert" className="mt-3 text-xs text-rose-700">
      <p>{store.loadError}</p>
      <button type="button" className="mt-1 min-h-9 font-semibold underline" onClick={() => { void store.refresh().catch(() => {}); }}>Retry loading</button>
    </div>}
  </div>;
}
