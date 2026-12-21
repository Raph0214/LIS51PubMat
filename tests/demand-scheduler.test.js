import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemandScheduler } from '../src/scene/demandScheduler.js';

function fixture(renderFrame) {
  const queued = new Map();
  let nextId = 0;
  const scheduler = createDemandScheduler(renderFrame, {
    requestFrame(callback) { const id = ++nextId; queued.set(id, callback); return id; },
    cancelFrame(id) { queued.delete(id); },
  });
  return {
    scheduler,
    step(time) {
      const [id, callback] = queued.entries().next().value ?? [];
      assert.ok(callback, 'a frame is scheduled');
      queued.delete(id);
      callback(time);
    },
    get queued() { return queued.size; },
  };
}

test('demand scheduler sleeps after a static frame and resumes on demand', () => {
  const deltas = [];
  const fixtureState = fixture((_, delta) => { deltas.push(delta); return false; });
  fixtureState.scheduler.wake();
  fixtureState.scheduler.wake();
  assert.equal(fixtureState.queued, 1);
  fixtureState.step(100);
  assert.equal(fixtureState.queued, 0);
  assert.deepEqual(deltas, [0]);
  fixtureState.scheduler.wake();
  fixtureState.step(5_000);
  assert.deepEqual(deltas, [0, 0], 'idle time does not become a large animation delta');
});

test('demand scheduler continues active animations then stops and can be cancelled', () => {
  const times = [];
  const fixtureState = fixture((time, delta) => {
    times.push([time, delta]);
    return times.length < 3;
  });
  fixtureState.scheduler.wake();
  fixtureState.step(20);
  fixtureState.step(36);
  fixtureState.step(52);
  assert.deepEqual(times, [[20, 0], [36, 0.016], [52, 0.016]]);
  assert.equal(fixtureState.queued, 0);
  fixtureState.scheduler.wake();
  assert.equal(fixtureState.queued, 1);
  fixtureState.scheduler.cancel();
  assert.equal(fixtureState.queued, 0);
});

test('a wake requested during a frame is not lost when that frame otherwise settles', () => {
  let fixtureState;
  let rendered = 0;
  fixtureState = fixture(() => {
    rendered++;
    if (rendered === 1) fixtureState.scheduler.wake();
    return false;
  });
  fixtureState.scheduler.wake();
  fixtureState.step(10);
  assert.equal(fixtureState.queued, 1);
  fixtureState.step(20);
  assert.equal(rendered, 2);
  assert.equal(fixtureState.queued, 0);
});
