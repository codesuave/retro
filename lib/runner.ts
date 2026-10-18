export const RUNNER_HZ = 60;
export const RUNNER_MAX_TICKS = RUNNER_HZ * 180;
export const RUNNER_MAX_SCORE = 20000;
export const RUNNER_EXPERT_SCORE = 6700;

export function runnerDifficulty(tick: number, score = 0) {
  const progress = Math.min(1, Math.max(0, tick / (RUNNER_HZ * 60)));
  const expert = Math.min(1, Math.max(0, (score - RUNNER_EXPERT_SCORE) / (RUNNER_MAX_SCORE - RUNNER_EXPERT_SCORE)));
  return {
    level: score >= RUNNER_EXPERT_SCORE ? 6 : Math.min(5, 1 + Math.floor(progress * 5)),
    speed: 7.2 + progress * 8 + expert * 4,
    minGap: 1.6 - progress * 0.55 - expert * 0.07,
    gapVariation: 0.5 - progress * 0.2 - expert * 0.12,
    obstacleWidth: 0.65 + progress * 0.2 + expert * 0.2,
    obstacleHeight: 0.6 + progress * 0.3 + expert * 0.1,
  };
}

export type RunnerState = {
  tick: number;
  distance: number;
  y: number;
  velocityY: number;
  obstacles: Array<{ id: number; x: number; width: number; height: number }>;
  status: 'running' | 'crashed' | 'complete';
  random: number;
  nextSpawn: number;
  nextId: number;
};

export function createRunner(seed: number): RunnerState {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Invalid runner seed');
  return { tick: 0, distance: 0, y: 0, velocityY: 0, obstacles: [], status: 'running', random: seed >>> 0, nextSpawn: 85, nextId: 1 };
}

function randomValue(seed: number): [number, number] {
  const next = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return [next, next / 4294967296];
}

export function stepRunner(state: RunnerState, jump: boolean): RunnerState {
  if (state.status !== 'running') return state;
  const tick = state.tick + 1;
  const difficulty = runnerDifficulty(tick, Math.floor(state.distance * 10));
  const { speed } = difficulty;
  let velocityY = jump && state.y === 0 ? 10.2 : state.velocityY;
  velocityY -= 27 / RUNNER_HZ;
  const y = Math.max(0, state.y + velocityY / RUNNER_HZ);
  if (y === 0) velocityY = 0;
  const obstacles = state.obstacles.map(obstacle => ({ ...obstacle, x: obstacle.x - speed / RUNNER_HZ })).filter(obstacle => obstacle.x > -5);
  let { random, nextSpawn, nextId } = state;
  if (tick >= nextSpawn) {
    let value: number;
    [random, value] = randomValue(random);
    const width = difficulty.obstacleWidth + value * 0.4;
    [random, value] = randomValue(random);
    const height = difficulty.obstacleHeight + value * 0.35;
    obstacles.push({ id: nextId++, x: 20, width, height });
    [random, value] = randomValue(random);
    nextSpawn = tick + Math.round((difficulty.minGap + value * difficulty.gapVariation) * RUNNER_HZ);
  }
  const collided = obstacles.some(obstacle => Math.abs(obstacle.x) < (obstacle.width + 0.58) / 2 && y + 0.12 < obstacle.height);
  const distance = Math.min(RUNNER_MAX_SCORE / 10, state.distance + speed / RUNNER_HZ);
  return { tick, distance, y, velocityY, obstacles, random, nextSpawn, nextId, status: collided ? 'crashed' : distance * 10 >= RUNNER_MAX_SCORE || tick === RUNNER_MAX_TICKS ? 'complete' : 'running' };
}

export function replayRunner(seed: number, ticks: number, jumps: readonly number[]): RunnerState {
  if (!Number.isInteger(ticks) || ticks < 0 || ticks > RUNNER_MAX_TICKS) throw new Error('Invalid runner duration');
  let previous = 0;
  for (const tick of jumps) {
    if (!Number.isInteger(tick) || tick <= previous || tick > ticks) throw new Error('Invalid jump sequence');
    previous = tick;
  }
  let state = createRunner(seed);
  let input = 0;
  while (state.tick < ticks && state.status === 'running') {
    const jump = jumps[input] === state.tick + 1;
    if (jump) input++;
    state = stepRunner(state, jump);
  }
  return state;
}
