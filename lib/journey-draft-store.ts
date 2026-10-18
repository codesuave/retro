import type { DraftInput, PrivateDraft } from './journey';
import type { Energy, RetroCategory } from './retro';
import type { RoomBootstrap } from './realtime-model';

export type DraftSaveState = 'idle' | 'saving' | 'saved' | 'submitting' | 'submitted' | 'deleting' | 'offline' | 'error' | 'conflict';
export type LocalDraft = PrivateDraft & {
  dirty: boolean;
  saveState: DraftSaveState;
  saveError?: string;
  conflict?: boolean;
  submitRequested?: boolean;
  deleting?: boolean;
  /** Kept until acknowledged, including across refreshes after an uncertain response. */
  uncertainInput?: DraftInput;
};
type Snapshot = { drafts: LocalDraft[]; status: 'loading' | 'saved' | 'saving' | 'offline' | 'error' | 'conflict'; error: string; loadError: string };
type Options = {
  load: () => Promise<{ drafts: PrivateDraft[] }>;
  save: (input: DraftInput) => Promise<{ draft: PrivateDraft; room: RoomBootstrap }>;
  remove?: (input: { id: string; expectedVersion: number }) => Promise<{ room: RoomBootstrap }>;
  persist?: (drafts: LocalDraft[]) => void;
  onRoomChange?: (room?: RoomBootstrap) => void;
  online: () => boolean;
  debounceMs?: number;
};
export class DraftRequestError extends Error {
  constructor(public status: number) { super('Could not save your private card.'); }
}
const sameContent = (a: Pick<PrivateDraft, 'category' | 'text' | 'energy' | 'linkedNoteIds'>, b: DraftInput | PrivateDraft) =>
  a.category === b.category && a.text === b.text && a.energy === (b.energy ?? 'mid') && JSON.stringify(a.linkedNoteIds) === JSON.stringify(b.linkedNoteIds ?? []);
const fromRemote = (draft: PrivateDraft): LocalDraft => ({ ...draft, dirty: false, saveState: draft.submitted ? 'submitted' : 'saved' });

/** Author-local edits and all draft mutations share one serial queue. */
export class JourneyDraftStore {
  private snapshot: Snapshot = { drafts: [], status: 'loading', error: '', loadError: '' };
  private listeners = new Set<() => void>();
  private pending: Promise<void> = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private loading = true;
  private loadError = '';
  private active = true;
  constructor(private options: Options) {}
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private emit(drafts = this.snapshot.drafts) {
    const issue = drafts.find(d => ['conflict', 'offline', 'error'].includes(d.saveState));
    const status: Snapshot['status'] = this.loading ? 'loading' : issue ? issue.saveState as Snapshot['status'] : this.loadError ? 'error' : drafts.some(d => ['saving', 'submitting', 'deleting'].includes(d.saveState)) ? 'saving' : 'saved';
    this.snapshot = { drafts, status, error: this.loadError || issue?.saveError || '', loadError: this.loadError };
    this.options.persist?.(drafts);
    this.listeners.forEach(listener => listener());
  }
  private update(id: string, fn: (draft: LocalDraft) => LocalDraft) { this.emit(this.snapshot.drafts.map(d => d.id === id ? fn(d) : d)); }
  private enqueue(operation: () => Promise<void>) {
    const task = this.pending.then(operation);
    this.pending = task.catch(() => {});
    return task;
  }
  restore = (drafts: LocalDraft[]) => {
    this.emit(drafts.filter(d => d && typeof d.id === 'string' && typeof d.text === 'string' && ['well', 'didnt', 'action'].includes(d.category)).map(d => ({
      ...d, energy: d.energy ?? 'mid', submitted: !!d.submitted, dirty: !!d.dirty,
      deleting: false,
      linkedNoteIds: d.linkedNoteIds ?? [],
      saveState: d.conflict ? 'conflict' : d.dirty || d.submitRequested || d.uncertainInput ? 'saving' : d.submitted ? 'submitted' : d.version ? 'saved' : 'idle',
    })));
  };
  private acknowledge(saved: PrivateDraft, input: DraftInput) {
    this.update(saved.id, local => {
      const dirty = !sameContent(local, input);
      const submitRequested = !saved.submitted && local.submitRequested;
      return { ...saved, ...(dirty ? { text: local.text, energy: local.energy, linkedNoteIds: local.linkedNoteIds } : {}), dirty, submitRequested, deleting: local.deleting,
        saveState: local.deleting ? 'deleting' : submitRequested ? 'submitting' : dirty ? 'saving' : saved.submitted ? 'submitted' : 'saved' };
    });
  }
  private merge(remote: PrivateDraft[], reloadId?: string) {
    const byId = new Map(remote.map(d => [d.id, d]));
    const carried: LocalDraft[] = [];
    const next = this.snapshot.drafts.map(local => {
      const saved = byId.get(local.id);
      byId.delete(local.id);
      if (!saved) {
        if (!local.version || local.uncertainInput || local.deleting) return local;
        if (local.dirty) {
          const now = Date.now();
          carried.push({ ...local, id: crypto.randomUUID(), version: 0, createdAt: now, updatedAt: now, submitted: false, frozen: false, revealed: false, publicNoteId: undefined, conflict: false, submitRequested: false, saveState: 'saving', saveError: undefined });
        }
        return null;
      }
      if (saved.version < local.version || local.deleting) return local;
      if (saved.revealed) {
        if (local.dirty && !sameContent(local, saved)) {
          const now = Date.now();
          carried.push({ ...local, id: crypto.randomUUID(), version: 0, createdAt: now, updatedAt: now, submitted: false, frozen: false, revealed: false, publicNoteId: undefined, conflict: false, submitRequested: false, uncertainInput: undefined, saveState: 'saving', saveError: undefined });
        }
        return fromRemote(saved);
      }
      const uncertain = local.uncertainInput;
      const acknowledged = uncertain && saved.version > uncertain.expectedVersion && sameContent(saved, uncertain) && (!uncertain.submit || saved.submitted);
      if (acknowledged) {
        const dirty = !sameContent(local, saved);
        return { ...fromRemote(saved), ...(dirty ? { text: local.text, energy: local.energy, linkedNoteIds: local.linkedNoteIds, dirty: true, saveState: 'saving' as const } : {}), submitRequested: !saved.submitted && local.submitRequested };
      }
      if (!local.dirty && !local.submitRequested && !uncertain) return fromRemote(saved);
      if (sameContent(local, saved)) {
        if (!saved.submitted && local.submitRequested) return { ...fromRemote(saved), submitRequested: true, uncertainInput: local.uncertainInput, saveState: local.saveError ? 'error' as const : 'submitting' as const, saveError: local.saveError };
        return fromRemote(saved);
      }
      if (reloadId === local.id) return { ...local, version: saved.version, submitted: saved.submitted, conflict: false, uncertainInput: undefined, saveState: 'error' as const, saveError: 'Latest version loaded. Review your text, then retry save.' };
      if (saved.version > local.version) return { ...local, conflict: true, saveState: 'conflict' as const, saveError: 'A newer version exists. Your text is kept.' };
      return local;
    });
    this.emit([...next.filter((d): d is LocalDraft => d !== null), ...Array.from(byId.values(), fromRemote), ...carried]);
  }
  private async load(reloadId?: string) {
    try {
      const result = await this.options.load();
      const recovered = this.snapshot.drafts.some(d => d.uncertainInput?.submit && result.drafts.some(remote => remote.id === d.id && remote.submitted && remote.version > d.uncertainInput!.expectedVersion && sameContent(remote, d.uncertainInput!)));
      this.loading = false; this.loadError = '';
      this.merge(result.drafts, reloadId);
      if (recovered && this.active) this.options.onRoomChange?.();
    } catch {
      this.loading = false;
      this.loadError = this.options.online() ? 'Couldn’t load your private cards. Your text is kept on this device.' : 'Offline · your text is kept on this device.';
      this.emit(this.snapshot.drafts.map(d => (d.dirty || d.submitRequested || d.uncertainInput) && !d.conflict ? {
        ...d, saveState: this.options.online() ? 'error' : 'offline', saveError: this.options.online() ? 'Couldn’t save · your text is kept on this device.' : 'Offline · your text is kept on this device.',
      } : d));
      throw new Error(this.loadError);
    }
  }
  private async write(id: string) {
    const draft = this.snapshot.drafts.find(d => d.id === id);
    if (!draft || draft.deleting || draft.revealed || draft.conflict || (!draft.dirty && !draft.submitRequested)) return;
    const input: DraftInput = { id, category: draft.category, text: draft.text, energy: draft.energy, expectedVersion: draft.version, linkedNoteIds: [...draft.linkedNoteIds], submit: !!draft.submitRequested && !!draft.text.trim() };
    this.update(id, d => ({ ...d, uncertainInput: input, saveState: input.submit ? 'submitting' : 'saving', saveError: undefined }));
    try {
      const result = await this.options.save(input);
      this.acknowledge(result.draft, input);
      if (this.active) this.options.onRoomChange?.(result.room);
    } catch (error) {
      const conflict = error instanceof DraftRequestError && error.status === 409;
      this.update(id, d => ({ ...d, conflict, saveState: conflict ? 'conflict' : this.options.online() ? 'error' : 'offline', saveError: conflict ? 'A newer version exists. Your text is kept.' : this.options.online() ? 'Couldn’t save · your text is kept on this device.' : 'Offline · your text is kept on this device.' }));
      // The POST may have committed before its response was lost. Reconcile before retrying.
      if (this.options.online()) {
        try {
          const result = await this.options.load();
          this.merge(result.drafts);
          const saved = result.drafts.find(d => d.id === id);
          if (saved && saved.version > input.expectedVersion && sameContent(saved, input) && (!input.submit || saved.submitted)) {
            if (this.active) this.options.onRoomChange?.();
            return;
          }
        } catch { /* Preserve the failed state and uncertain write. */ }
      }
      throw new Error('Your private card is kept on this device.');
    }
  }
  private async drain(ids = this.snapshot.drafts.map(d => d.id)) {
    let failed = false;
    for (const id of ids) {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!this.active) break;
        const draft = this.snapshot.drafts.find(d => d.id === id);
        if (!draft || draft.deleting || draft.revealed || draft.conflict || ['error', 'offline'].includes(draft.saveState) || (!draft.dirty && !draft.submitRequested)) break;
        try { await this.write(id); } catch { failed = true; break; }
      }
    }
    if (this.snapshot.drafts.some(d => d.dirty && d.saveState === 'saving')) this.schedule();
    if (failed) throw new Error('Some private cards could not be saved. Your text is kept.');
  }
  private schedule() {
    clearTimeout(this.timer);
    if (!this.active) return;
    this.timer = setTimeout(() => { void this.flush().catch(() => {}); }, this.options.debounceMs ?? 400);
  }
  add = (category: RetroCategory) => {
    const empty = this.snapshot.drafts.find(d => d.category === category && !d.revealed && !d.submitted && !d.text && !d.dirty);
    if (empty) return empty.id;
    const now = Date.now(); const id = crypto.randomUUID();
    this.emit([...this.snapshot.drafts, { id, category, text: '', energy: 'mid', submitted: false, version: 0, linkedNoteIds: [], createdAt: now, updatedAt: now, frozen: false, revealed: false, dirty: false, saveState: 'idle' }]);
    return id;
  };
  edit = (id: string, text: string, linkedNoteIds?: string[]) => {
    if (this.snapshot.drafts.find(d => d.id === id)?.deleting) return;
    this.update(id, d => ({ ...d, text, linkedNoteIds: linkedNoteIds ?? d.linkedNoteIds, dirty: true, saveState: d.conflict ? 'conflict' : this.options.online() ? d.submitRequested ? 'submitting' : 'saving' : 'offline', saveError: d.conflict ? d.saveError : this.options.online() ? undefined : 'Offline · your text is kept on this device.' }));
    if (this.options.online()) this.schedule();
  };
  setEnergy = (id: string, energy: Energy) => {
    if (this.snapshot.drafts.find(d => d.id === id)?.deleting) return;
    this.update(id, d => ({ ...d, energy }));
    const draft = this.snapshot.drafts.find(d => d.id === id);
    if (draft && (draft.text || draft.version)) this.edit(id, draft.text);
  };
  submit = (id: string) => {
    const draft = this.snapshot.drafts.find(d => d.id === id);
    if (!draft || draft.deleting || !draft.text.trim() || draft.submitRequested || draft.revealed || draft.conflict) return Promise.resolve(false);
    if (draft.submitted) return Promise.resolve(true);
    clearTimeout(this.timer);
    this.update(id, d => ({ ...d, submitRequested: true, saveState: this.options.online() ? 'submitting' : 'offline', saveError: this.options.online() ? undefined : 'Offline · your text is kept on this device.' }));
    return this.enqueue(() => this.drain([id])).then(() => !!this.snapshot.drafts.find(d => d.id === id)?.submitted);
  };
  flush = () => { clearTimeout(this.timer); return this.enqueue(() => this.drain()); };
  remove = (id: string) => {
    const draft = this.snapshot.drafts.find(d => d.id === id);
    if (!draft || draft.deleting || draft.revealed) return Promise.resolve();
    this.update(id, d => ({ ...d, deleting: true, saveState: 'deleting', saveError: undefined }));
    return this.enqueue(async () => {
      const current = this.snapshot.drafts.find(d => d.id === id);
      if (!current) return;
      const finish = (room?: RoomBootstrap) => {
        this.emit(this.snapshot.drafts.filter(d => d.id !== id));
        if (this.active) this.options.onRoomChange?.(room);
      };
      if (!current.version && !current.uncertainInput) { finish(); return; }
      try {
        if (!this.options.online()) throw new Error('Offline');
        if (!this.options.remove) throw new Error('Delete unavailable');
        const result = await this.options.remove({ id, expectedVersion: current.version });
        finish(result.room);
      } catch (error) {
        // A successful delete may have lost its response. Never recreate that card.
        if (this.options.online()) {
          try {
            const result = await this.options.load();
            if (!result.drafts.some(d => d.id === id)) { finish(); return; }
          } catch { /* Keep the card and offer deletion again. */ }
        }
        const conflict = error instanceof DraftRequestError && error.status === 409;
        this.update(id, d => ({ ...d, deleting: false, conflict, saveState: conflict ? 'conflict' : this.options.online() ? 'error' : 'offline', saveError: conflict ? 'This card changed. Reload latest before deleting.' : this.options.online() ? 'Couldn’t delete this card. Try deleting again.' : 'Offline · reconnect to delete this card.' }));
        throw new Error('Could not delete this card.');
      }
    });
  };
  refresh = () => this.enqueue(async () => { await this.load(); await this.drain(); });
  retry = (id: string) => this.enqueue(async () => {
    await this.load();
    this.update(id, d => d.conflict || d.revealed ? d : { ...d, saveState: d.submitRequested ? 'submitting' : d.dirty ? 'saving' : d.submitted ? 'submitted' : 'saved', saveError: undefined });
    await this.drain([id]);
  });
  reloadVersion = (id?: string) => this.enqueue(() => this.load(id ?? this.snapshot.drafts.find(d => d.conflict)?.id));
  offline = () => this.emit(this.snapshot.drafts.map(d => d.dirty || d.submitRequested ? { ...d, saveState: 'offline', saveError: 'Offline · your text is kept on this device.' } : d));
  reconnect = () => this.enqueue(async () => {
    await this.load();
    this.emit(this.snapshot.drafts.map(d => !d.conflict && (d.saveState === 'offline' || (d.saveState === 'error' && (d.dirty || d.submitRequested || d.uncertainInput))) ? { ...d, saveState: d.submitRequested ? 'submitting' : 'saving', saveError: undefined } : d));
    await this.drain();
  });
  start = () => { this.active = true; };
  cancel = () => { this.active = false; clearTimeout(this.timer); };
}
