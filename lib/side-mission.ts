import { RoomError, type RoomActor, type RoomState } from './realtime-model';
import { replayRunner, RUNNER_HZ, RUNNER_MAX_TICKS } from './runner';

export type SideMissionRun = { id: string; seed: number; startedAt: number; closedAt: number | null; settled: boolean };
export type SideMissionBest = { score: number; name: string; achievedAt: number };
export type SideMission = { closedAt: number | null; runs: Record<string, SideMissionRun>; bests: Record<string, SideMissionBest> };
export type GameCommand = { type: 'game.start'; runId: string } | { type: 'game.finish'; runId: string; ticks: number; jumps: number[] } | { type: 'game.reopen' };
export function emptySideMission(): SideMission { return { closedAt: null, runs: {}, bests: {} }; }
export function writingStage(state: RoomState): boolean {
  const j = state.journey;
  return !!j && !j.revealEnabled.well && !j.revealEnabled.didnt && (j.phase === 'LOBBY' || j.phase === 'PRIVATE_WRITING');
}
export function gameAvailable(state: RoomState): boolean { return writingStage(state) && state.sideMission?.closedAt == null; }
export function closeSideMission(state: RoomState, now: number): RoomState {
  if (state.sideMission?.closedAt != null) return state;
  return { ...state, sideMission: { ...(state.sideMission ?? emptySideMission()), runs: Object.fromEntries(Object.entries(state.sideMission?.runs ?? {}).map(([id, run]) => [id, { ...run, closedAt: run.closedAt ?? now }])), closedAt: now } };
}
function seedFor(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}
export function applyGameCommand(state: RoomState, command: GameCommand, actor: RoomActor, now: number): RoomState {
  const game = state.sideMission ?? emptySideMission();
  if (command.type === 'game.reopen') {
    if (actor.groupRole !== 'admin' && state.access.authorId !== actor.id && !state.access.admins.includes(actor.id)) throw new RoomError(403, 'Board admin required');
    if (!writingStage(state)) throw new RoomError(409, 'Hide both reflection columns and return to writing first');
    return { ...state, sideMission: { ...game, closedAt: null } };
  }
  const run = game.runs[actor.id];
  if (command.type === 'game.start') {
    if (!gameAvailable(state)) throw new RoomError(409, 'The side mission is closed during discussion');
    if (run?.id === command.runId) return state;
    if (run && !run.settled && now - run.startedAt < RUNNER_MAX_TICKS / RUNNER_HZ * 1000 + 5000) throw new RoomError(409, 'Finish your current run first');
    const nextRun: SideMissionRun = { id: command.runId, seed: seedFor(`${actor.id}:${command.runId}:${now}`), startedAt: now, closedAt: null, settled: false };
    return { ...state, sideMission: { ...game, runs: { ...game.runs, [actor.id]: nextRun } } };
  }
  if (!run || run.id !== command.runId) throw new RoomError(409, 'This run does not belong to you or has expired');
  if (run.settled) return state;
  if (!Number.isSafeInteger(command.ticks) || command.ticks < 0 || command.ticks > RUNNER_MAX_TICKS || !Array.isArray(command.jumps) || command.jumps.length > RUNNER_MAX_TICKS) throw new RoomError(400, 'Invalid run replay');
  let previous = 0;
  for (const tick of command.jumps) {
    if (!Number.isSafeInteger(tick) || tick <= previous || tick > command.ticks) throw new RoomError(400, 'Invalid jump sequence');
    previous = tick;
  }
  const cutoff = run.closedAt ?? game.closedAt;
  const elapsed = Math.max(0, Math.floor((Math.min(now, cutoff ?? now) - run.startedAt + (cutoff === null ? 250 : 0)) * RUNNER_HZ / 1000));
  if (cutoff === null && command.ticks > elapsed) throw new RoomError(400, 'Run is ahead of server time');
  const ticks = Math.min(command.ticks, elapsed);
  const replay = replayRunner(run.seed, ticks, command.jumps.filter(tick => tick <= ticks));
  const score = Math.floor(replay.distance * 10);
  const best = game.bests[actor.id];
  return { ...state, sideMission: { ...game, runs: { ...game.runs, [actor.id]: { ...run, settled: true } }, bests: { ...game.bests, ...(score > 0 && (!best || score > best.score) ? { [actor.id]: { score, name: (state.crew[actor.id]?.name ?? actor.name).slice(0, 30), achievedAt: now } } : {}) } } };
}
export function gameRanking(game: SideMission | undefined) {
  const sorted = Object.entries(game?.bests ?? {}).sort(([a, x], [b, y]) => y.score - x.score || a.localeCompare(b));
  let rank = 0;
  return sorted.map(([userId, best], index) => {
    if (index === 0 || sorted[index - 1][1].score !== best.score) rank = index + 1;
    return { userId, ...best, rank };
  });
}
export function normalizeSideMission(value: unknown): SideMission {
  if (!value || typeof value !== 'object' || !('closedAt' in value) || !('runs' in value) || !('bests' in value)) throw new RoomError(400, 'Invalid side mission');
  const { closedAt, runs, bests } = value;
  if (closedAt !== null && (typeof closedAt !== 'number' || !Number.isFinite(closedAt) || closedAt < 0)) throw new RoomError(400, 'Invalid game closing time');
  if (!runs || typeof runs !== 'object' || Array.isArray(runs) || !bests || typeof bests !== 'object' || Array.isArray(bests)) throw new RoomError(400, 'Invalid game records');
  const game = emptySideMission(); game.closedAt = closedAt;
  for (const [id, run] of Object.entries(runs)) {
    if (!run || typeof run !== 'object' || typeof run.id !== 'string' || run.id.length > 100 || !Number.isSafeInteger(run.seed) || run.seed < 0 || run.seed > 4294967295 || !Number.isFinite(run.startedAt) || run.startedAt < 0 || typeof run.settled !== 'boolean') throw new RoomError(400, 'Invalid saved run');
    if (run.closedAt !== null && (typeof run.closedAt !== 'number' || !Number.isFinite(run.closedAt) || run.closedAt < 0)) throw new RoomError(400, 'Invalid run cutoff');
    game.runs[id] = { id: run.id, seed: run.seed, startedAt: run.startedAt, closedAt: run.closedAt, settled: run.settled };
  }
  for (const [id, best] of Object.entries(bests)) {
    if (!best || typeof best !== 'object' || typeof best.name !== 'string' || best.name.length > 30 || !Number.isSafeInteger(best.score) || best.score < 0 || !Number.isFinite(best.achievedAt) || best.achievedAt < 0) throw new RoomError(400, 'Invalid saved score');
    game.bests[id] = { name: best.name, score: best.score, achievedAt: best.achievedAt };
  }
  return game;
}
