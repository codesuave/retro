import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRunner, stepRunner, replayRunner, runnerDifficulty, RUNNER_MAX_TICKS, RUNNER_HZ, RUNNER_MAX_SCORE, RUNNER_EXPERT_SCORE } from '../lib/runner';

test('seeded runner is deterministic and replay agrees with live ticks', () => {
  let state = createRunner(42);
  const jumps: number[] = [];
  while (state.status === 'running') {
    const jump = state.y === 0 && state.obstacles.some(obstacle => obstacle.x > 0 && obstacle.x < runnerDifficulty(state.tick, Math.floor(state.distance * 10)).speed * 0.24);
    if (jump) jumps.push(state.tick + 1);
    state = stepRunner(state, jump);
  }
  assert.deepEqual(replayRunner(42, state.tick, jumps), state);
  assert.deepEqual(replayRunner(42, state.tick, jumps), replayRunner(42, state.tick, jumps));
  assert.ok(state.distance > 0);
  assert.ok(state.tick <= RUNNER_MAX_TICKS);
  assert.equal(Math.floor(state.distance * 10), RUNNER_MAX_SCORE);
  assert.equal(state.status, 'complete');
});

test('without jumping a runner crashes and cannot earn points after collision', () => {
  const state = replayRunner(12, RUNNER_MAX_TICKS, []);
  assert.equal(state.status, 'crashed');
  assert.ok(state.tick < RUNNER_MAX_TICKS);
  assert.equal(stepRunner(state, true), state);
});

test('jump physics lands and does not allow midair jumps', () => {
  const start = createRunner(4);
  let state = stepRunner(start, true);
  assert.ok(state.y > 0);
  assert.deepEqual(stepRunner(state, true), stepRunner(state, false));
  for (let i = 0; i < 60; i++) state = stepRunner(state, false);
  assert.equal(state.y, 0);
  assert.equal(state.velocityY, 0);
  assert.equal(start.tick, 0);
});

test('frame grouping cannot change the fixed-tick score', () => {
  const run = (batch: number) => {
    let state = createRunner(200);
    for (let frame = 0; frame < 120 / batch; frame++) for (let tick = 0; tick < batch; tick++) state = stepRunner(state, false);
    return state;
  };
  assert.deepEqual(run(1), run(4));
});

test('replay rejects malformed jump histories and durations', () => {
  for (const ticks of [-1, 0.5, NaN, RUNNER_MAX_TICKS + 1]) assert.throws(() => replayRunner(1, ticks, []));
  for (const jumps of [[0], [1, 1], [3, 2], [11], [1.5], [NaN]]) assert.throws(() => replayRunner(1, 10, jumps));
  assert.throws(() => createRunner(-1));
  assert.throws(() => createRunner(2 ** 32));
  assert.equal(replayRunner(0, 0, []).tick, 0);
});

test('difficulty increases through five levels with bounded speed and jumpable spacing', () => {
  const levels = [0, 720, 1440, 2160, 2880].map(runnerDifficulty);
  assert.deepEqual(levels.map(level => level.level), [1, 2, 3, 4, 5]);
  for (let index = 1; index < levels.length; index++) {
    assert.ok(levels[index].speed > levels[index - 1].speed);
    assert.ok(levels[index].minGap < levels[index - 1].minGap);
    assert.ok(levels[index].obstacleHeight > levels[index - 1].obstacleHeight);
  }
  assert.deepEqual(runnerDifficulty(RUNNER_MAX_TICKS * 2), runnerDifficulty(RUNNER_MAX_TICKS));
  let jump = stepRunner(createRunner(0), true);
  let flightTicks = 1;
  while (jump.y > 0) { jump = stepRunner(jump, false); flightTicks++; }
  assert.ok(runnerDifficulty(RUNNER_MAX_TICKS).minGap > flightTicks / RUNNER_HZ + 0.2);
});

test('late-run obstacles are taller and closer while a timed player can finish every level', () => {
  for (const seed of [0, 1, 42, 200, 4294967295]) {
    let state = createRunner(seed);
    const jumps: number[] = [];
    while (state.status === 'running') {
      const jump = state.y === 0 && state.obstacles.some(obstacle => obstacle.x > 0 && obstacle.x < runnerDifficulty(state.tick, Math.floor(state.distance * 10)).speed * 0.24);
      if (jump) jumps.push(state.tick + 1);
      state = stepRunner(state, jump);
    }
    assert.equal(state.status, 'complete', `Seed ${seed} remains achievable through level five`);
    assert.equal(Math.floor(state.distance * 10), RUNNER_MAX_SCORE);
    assert.equal(stepRunner(state, false), state);
    assert.deepEqual(replayRunner(seed, state.tick, jumps), state);
  }
});

test('the expert stretch after 6700 increases precision without eliminating the landing gap', () => {
  const before = runnerDifficulty(3600, RUNNER_EXPERT_SCORE - 1);
  const expert = runnerDifficulty(6000, 15000);
  const final = runnerDifficulty(RUNNER_MAX_TICKS, RUNNER_MAX_SCORE);
  assert.equal(before.level, 5);
  assert.equal(expert.level, 6);
  assert.ok(expert.speed > before.speed);
  assert.ok(final.speed > expert.speed);
  assert.ok(final.minGap < expert.minGap);
  assert.ok(final.obstacleHeight > expert.obstacleHeight);
  assert.ok(final.minGap > 0.95);
  assert.equal(RUNNER_MAX_SCORE, 20000);
});
