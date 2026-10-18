import type { MeetingState } from './journey';

export const phaseInstructions: Record<MeetingState, { title: string; description: string; cue: string }> = {
  LOBBY: { title: 'Get ready to reflect', description: 'When the facilitator begins, everyone can write privately before any new cards are shared.', cue: 'SESSION SETUP' },
  PRIVATE_WRITING: { title: 'Write privately', description: 'Add what went well and what could be improved. Only you can see your drafts until the facilitator reveals them.', cue: 'REFLECTION' },
  POSITIVES_REVEAL: { title: 'Reveal what went well', description: 'The facilitator reveals these cards one at a time. Each revealed card appears in the first column for everyone.', cue: 'WHAT WENT WELL' },
  POSITIVES_DISCUSSION: { title: 'Discuss what went well', description: 'Talk through the shared cards and the practices or moments worth carrying forward.', cue: 'DISCUSSION' },
  CHALLENGES_REVEAL: { title: 'Reveal what could improve', description: 'The facilitator reveals these cards one at a time. Unrevealed cards remain private.', cue: 'WHAT COULD IMPROVE' },
  CHALLENGES_DISCUSSION: { title: 'Discuss what could improve', description: 'Explore the challenges together with curiosity. They stay visible as part of the shared record.', cue: 'DISCUSSION' },
  ACTION_PLANNING: { title: 'Draft action proposals', description: 'Write possible next steps privately and link them to revealed cards when useful.', cue: 'ACTION PLANNING' },
  ACTIONS_REVEAL: { title: 'Reveal action proposals', description: 'The facilitator reveals proposals one at a time in the action column.', cue: 'PROPOSALS' },
  COMMITMENT: { title: 'Agree on next steps', description: 'Review the revealed proposals and use the existing action controls to assign owners and follow up.', cue: 'COMMITMENTS' },
  COMPLETE: { title: 'Session complete', description: 'The shared cards remain on the board, ready to revisit at your next retrospective.', cue: 'COMPLETE' },
};
