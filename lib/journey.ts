import type { Energy, RetroCategory as Category } from './retro';

export const meetingPhases = [
  'LOBBY', 'PRIVATE_WRITING', 'POSITIVES_REVEAL', 'POSITIVES_DISCUSSION',
  'CHALLENGES_REVEAL', 'CHALLENGES_DISCUSSION', 'ACTION_PLANNING',
  'ACTIONS_REVEAL', 'COMMITMENT', 'COMPLETE',
] as const;
export type MeetingState = typeof meetingPhases[number];
export const phaseRegistry: Record<MeetingState, { title: string; reveal?: Category; writing?: boolean }> = {
  LOBBY: { title: 'Lobby' },
  PRIVATE_WRITING: { title: 'Private reflection', writing: true },
  POSITIVES_REVEAL: { title: 'Reveal positives', reveal: 'well' },
  POSITIVES_DISCUSSION: { title: 'Discuss positives' },
  CHALLENGES_REVEAL: { title: 'Reveal challenges', reveal: 'didnt' },
  CHALLENGES_DISCUSSION: { title: 'Discuss challenges' },
  ACTION_PLANNING: { title: 'Plan actions privately', writing: true },
  ACTIONS_REVEAL: { title: 'Reveal action proposals', reveal: 'action' },
  COMMITMENT: { title: 'Make commitments' },
  COMPLETE: { title: 'Meeting complete' },
};
export type Journey = {
  phase: MeetingState;
  version: number;
  ready: Record<string, boolean>;
  queues: Partial<Record<Category, { total: number; revealed: number }>>;
  /** Public counts only. Draft text and authors stay in the private draft table. */
  activity: Partial<Record<'well' | 'didnt', number>>;
  /** Public submissions are automatic only while the facilitator enables a column. */
  revealEnabled: Record<'well' | 'didnt', boolean>;
};
export function newJourney(): Journey { return { phase: 'LOBBY', version: 0, ready: {}, queues: {}, activity: { well: 0, didnt: 0 }, revealEnabled: { well: false, didnt: false } }; }
export function nextPhase(phase: MeetingState): MeetingState | undefined { return meetingPhases[meetingPhases.indexOf(phase) + 1]; }
export type Commitment = {
  ownerId?: string;
  ownerName?: string;
  checkInDate?: string;
  status: 'proposal' | 'committed' | 'in_progress' | 'done' | 'merged';
  version: number;
  mergedInto?: string;
  sourceIds: string[];
};
export type PrivateDraft = {
  id: string;
  category: Category;
  text: string;
  energy: Energy;
  version: number;
  linkedNoteIds: string[];
  submitted: boolean;
  createdAt: number;
  updatedAt: number;
  frozen: boolean;
  revealed: boolean;
  publicNoteId?: string;
};
export type DraftInput = { id: string; category: Category; text: string; energy?: Energy; expectedVersion: number; linkedNoteIds?: string[]; submit?: boolean };
export type JourneyCommand =
  | { type: 'journey.start' }
  | { type: 'journey.advance'; expectedPhase: MeetingState; expectedVersion: number; acknowledgeNotReady?: boolean }
  | { type: 'journey.reveal'; category: 'well' | 'didnt'; expectedVersion: number }
  | { type: 'journey.reveal.set'; category: 'well' | 'didnt'; enabled: boolean; expectedVersion: number }
  | { type: 'journey.ready'; ready: boolean }
  | { type: 'commitment.edit'; noteId: string; expectedVersion: number; text?: string; ownerId?: string; checkInDate?: string; linkedNoteIds?: string[] }
  | { type: 'commitment.merge'; noteId: string; sourceNoteId: string; expectedVersion: number; expectedSourceVersion: number }
  | { type: 'commitment.commit'; noteId: string; expectedVersion: number }
  | { type: 'commitment.status'; noteId: string; expectedVersion: number; status: 'committed' | 'in_progress' | 'done' };
