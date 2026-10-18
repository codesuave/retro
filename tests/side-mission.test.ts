import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultRoomState, applyRoomCommand, parseRoomCommand, normalizeRoomState, type RoomState } from '../lib/realtime-model';
import { newJourney } from '../lib/journey';
import { gameAvailable, gameRanking } from '../lib/side-mission';
import { createRunner, stepRunner, runnerDifficulty, replayRunner, RUNNER_MAX_TICKS, RUNNER_HZ, RUNNER_MAX_SCORE } from '../lib/runner';

const owner = { id: 'owner', name: 'Owner' };
const player = { id: 'player', name: 'Player' };
const other = { id: 'other', name: 'Other' };
function room(): RoomState { return { ...defaultRoomState('Retro', owner.id), journey: newJourney() }; }
function start(state = room(), at = 1000, runId = 'run') { return applyRoomCommand(state, { type: 'game.start', runId }, player, at); }

test('personal best comes from replay, never decreases, and retries do not overwrite it', () => {
  let state = start();
  const run = state.sideMission!.runs.player;
  state = applyRoomCommand(state, { type: 'game.finish', runId: 'run', ticks: 120, jumps: [90] }, player, 4000);
  const score = Math.floor(replayRunner(run.seed, 120, [90]).distance * 10);
  assert.equal(state.sideMission!.bests.player.score, score);
  state = applyRoomCommand(state, { type: 'game.finish', runId: 'run', ticks: 1, jumps: [] }, player, 5000);
  assert.equal(state.sideMission!.bests.player.score, score);
  state = start(state, 6000, 'second');
  state = applyRoomCommand(state, { type: 'game.finish', runId: 'second', ticks: 5, jumps: [] }, player, 7000);
  assert.equal(state.sideMission!.bests.player.score, score);
  assert.deepEqual(normalizeRoomState(JSON.parse(JSON.stringify(state))), state);
});

test('cancelling before gameplay settles the run without creating a zero-score ranking', () => {
  const state = applyRoomCommand(start(), { type: 'game.finish', runId: 'run', ticks: 0, jumps: [] }, player, 2000);
  assert.equal(state.sideMission?.runs.player.settled, true);
  assert.deepEqual(gameRanking(state.sideMission), []);
});

test('a full expert run beyond one minute validates and saves exactly 20000 points', () => {
  const state = start();
  let runner = createRunner(state.sideMission!.runs.player.seed);
  const jumps: number[] = [];
  while (runner.status === 'running') {
    const jump = runner.y === 0 && runner.obstacles.some(obstacle => obstacle.x > 0 && obstacle.x < runnerDifficulty(runner.tick, Math.floor(runner.distance * 10)).speed * 0.24);
    if (jump) jumps.push(runner.tick + 1);
    runner = stepRunner(runner, jump);
  }
  assert.equal(runner.status, 'complete');
  assert.ok(runner.tick > RUNNER_HZ * 60);
  const command = parseRoomCommand({ type: 'game.finish', runId: 'run', ticks: runner.tick, jumps });
  const saved = applyRoomCommand(state, command, player, 1000 + Math.ceil(runner.tick / RUNNER_HZ * 1000));
  assert.equal(saved.sideMission?.bests.player.score, RUNNER_MAX_SCORE);
});

test('revealing either column closes and latches the game, and banks to the strict cutoff', () => {
  for (const category of ['well', 'didnt'] as const) {
    let state = start();
    const run = state.sideMission!.runs.player;
    state = applyRoomCommand(state, { type: 'journey.reveal.set', category, enabled: true, expectedVersion: 0 }, owner, 2000);
    assert.equal(gameAvailable(state), false);
    assert.equal(state.sideMission!.closedAt, 2000);
    state = applyRoomCommand(state, { type: 'journey.reveal.set', category, enabled: false, expectedVersion: 1 }, owner, 2100);
    assert.equal(gameAvailable(state), false);
    assert.throws(() => start(state, 2200, 'new'), /closed during discussion/);
    assert.throws(() => applyRoomCommand(state, { type: 'game.reopen' }, player, 2200), /admin/);
    state = applyRoomCommand(state, { type: 'game.reopen' }, owner, 2200);
    assert.equal(gameAvailable(state), true);
    state = applyRoomCommand(state, { type: 'game.finish', runId: 'run', ticks: 120, jumps: [70] }, player, 6000);
    assert.equal(state.sideMission!.bests.player.score, Math.floor(replayRunner(run.seed, 60, []).distance * 10));
  }
});

test('phase advance closes play and hiding columns cannot reopen a discussion phase', () => {
  let state = start();
  state = applyRoomCommand(state, { type: 'journey.advance', expectedPhase: 'LOBBY', expectedVersion: 0 }, owner, 1500);
  assert.equal(gameAvailable(state), true);
  state = applyRoomCommand(state, { type: 'journey.advance', expectedPhase: 'PRIVATE_WRITING', expectedVersion: 1 }, owner, 2000);
  assert.equal(gameAvailable(state), false);
  assert.throws(() => applyRoomCommand(state, { type: 'game.reopen' }, owner, 3000), /return to writing/);
  assert.equal(gameAvailable({ ...room(), journey: { ...newJourney(), revealEnabled: { well: true, didnt: false } } }), false);
  assert.equal(gameAvailable(defaultRoomState('Classic', 'owner')), false);
});

test('hiding an already revealed column on a board predating games does not reopen play', () => {
  const older = { ...room(), journey: { ...newJourney(), revealEnabled: { well: true, didnt: false } } };
  const hidden = applyRoomCommand(older, { type: 'journey.reveal.set', category: 'well', enabled: false, expectedVersion: 0 }, owner, 2000);
  assert.equal(gameAvailable(hidden), false);
  assert.equal(hidden.sideMission?.closedAt, 2000);
});

test('actor ownership, elapsed time, input bounds, and stale run replacement are enforced', () => {
  let state = start();
  assert.throws(() => applyRoomCommand(state, { type: 'game.finish', runId: 'run', ticks: 10, jumps: [] }, other, 5000), /does not belong/);
  assert.throws(() => applyRoomCommand(state, { type: 'game.finish', runId: 'run', ticks: 120, jumps: [] }, player, 1100), /ahead of server/);
  assert.throws(() => start(state, 1200, 'second'), /current run/);
  assert.throws(() => parseRoomCommand({ type: 'game.finish', runId: 'run', ticks: RUNNER_MAX_TICKS + 1, jumps: [] }));
  for (const jumps of [[0], [4, 4], [5, 3], [11], [1.5]]) assert.throws(() => parseRoomCommand({ type: 'game.finish', runId: 'run', ticks: 10, jumps }));
  state = start(state, 1000 + RUNNER_MAX_TICKS / RUNNER_HZ * 1000 + 6000, 'replacement');
  assert.equal(state.sideMission!.runs.player.id, 'replacement');
  assert.equal(Object.keys(state.sideMission!.runs).length, 1);
});

test('leaderboard uses competition ranks for ties and retains each actor', () => {
  let state = start();
  state = applyRoomCommand(state, { type: 'game.finish', runId: 'run', ticks: 60, jumps: [] }, player, 3000);
  state = applyRoomCommand(state, { type: 'game.start', runId: 'other-run' }, other, 1000);
  state = applyRoomCommand(state, { type: 'game.finish', runId: 'other-run', ticks: 60, jumps: [] }, other, 3000);
  assert.deepEqual(gameRanking(state.sideMission).map(entry => entry.rank), [1, 1]);
  assert.equal(gameRanking(state.sideMission).find(entry => entry.userId === player.id)?.name, 'Player');
});
