import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../src/props/catalog.js';
import { createInvestigationSession } from '../src/investigation/session.js';

test('submission requires a selection and validates against the stored target', () => {
  for (const target of TRACKS) {
    const session = createInvestigationSession();
    session.start(target);
    assert.match(session.submit().error, /Select a track/);
    assert.equal(session.completed, false);
    for (const track of TRACKS) assert.equal(session.select(track), true);
    if (session.selected !== target) session.select(target);
    assert.deepEqual(session.submit(), { result: 'success' });
    assert.equal(session.completed, true);
    assert.equal(session.select(TRACKS[0]), false);
    assert.ok(session.submit().error);
    assert.equal(session.result, 'success');
    session.start(target);
    assert.equal(session.selected, null);
    assert.equal(session.result, null);
    session.select(TRACKS.find((track) => track !== target));
    assert.deepEqual(session.submit(), { result: 'incorrect' });
    assert.equal(session.completed, true);
    assert.equal(session.target, undefined);
  }
});
