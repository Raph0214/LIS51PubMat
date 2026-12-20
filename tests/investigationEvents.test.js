import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvestigationEvents, formatInvestigationDuration } from '../src/telemetry/investigationEvents.js';

test('active restart emits ended, restarted, started in order and starts a fresh timer', () => {
  const events = [];
  let time = 10_000;
  const logger = createInvestigationEvents({ emit: (...event) => events.push(event), now: () => time });
  logger.start('Finance');
  time += 272_000;
  logger.prepareRestart();
  logger.start('Archiving');
  time += 61_000;
  assert.deepEqual(events, [
    ['investigation_started', { targetTrack: 'Finance' }],
    ['investigation_ended', { targetTrack: 'Finance', durationSeconds: 272 }],
    ['investigation_restarted', {}],
    ['investigation_started', { targetTrack: 'Archiving' }],
  ]);
  assert.equal(logger.active, true);
  assert.deepEqual(logger.end(), { targetTrack: 'Archiving', durationSeconds: 61 });
});

test('completion logs exactly once with actual outcome, evidence snapshot, and duration', () => {
  const events = [];
  let time = 0;
  const logger = createInvestigationEvents({ emit: (...event) => events.push(event), now: () => time });
  const evidenceStatuses = { Ledger: 'confirmed' };
  logger.start('Librarianship');
  time = 94_000;
  const completed = logger.complete({ result: 'incorrect', selectedTrack: 'Finance', evidenceStatuses });
  assert.deepEqual(completed, {
    result: 'incorrect', targetTrack: 'Librarianship', selectedTrack: 'Finance', evidenceStatuses, durationSeconds: 94,
  });
  assert.equal(logger.complete({ result: 'incorrect', selectedTrack: 'Finance', evidenceStatuses }), false);
  assert.deepEqual(events, [
    ['investigation_started', { targetTrack: 'Librarianship' }],
    ['investigation_completed', completed],
  ]);
  assert.equal(logger.active, false);
});

test('correct and incorrect submissions each produce one completion and no answer-specific event', () => {
  for (const result of ['correct', 'incorrect']) {
    const events = [];
    const logger = createInvestigationEvents({ emit: (...event) => events.push(event), now: () => 0 });
    logger.start('Finance');
    logger.complete({
      result, selectedTrack: result === 'correct' ? 'Finance' : 'Archiving', evidenceStatuses: {},
    });
    assert.equal(events.filter(([name]) => name === 'investigation_completed').length, 1);
    assert.equal(events.some(([name]) => name === 'answer_correct' || name === 'answer_incorrect'), false);
  }
});

test('abandonment ends only an active investigation and a later play is marked as a restart', () => {
  const events = [];
  let time = 500;
  const logger = createInvestigationEvents({ emit: (...event) => events.push(event), now: () => time });
  logger.start('Health Information');
  time += 4_000;
  assert.deepEqual(logger.end(), { targetTrack: 'Health Information', durationSeconds: 4 });
  assert.equal(logger.end(), false);
  logger.start('Legal Information');
  assert.deepEqual(events.map(([event]) => event), [
    'investigation_started', 'investigation_ended', 'investigation_restarted', 'investigation_started',
  ]);
});

test('restarting after a completed investigation emits restart then fresh start without ended', () => {
  const events = [];
  const logger = createInvestigationEvents({ emit: (...event) => events.push(event), now: () => 0 });
  logger.start('Finance');
  logger.complete({ result: 'correct', selectedTrack: 'Finance', evidenceStatuses: {} });
  logger.prepareRestart();
  logger.start('Archiving');
  assert.deepEqual(events.map(([event]) => event), [
    'investigation_started', 'investigation_completed', 'investigation_restarted', 'investigation_started',
  ]);
});

test('investigation durations use readable minutes and seconds', () => {
  assert.equal(formatInvestigationDuration(0), '0s');
  assert.equal(formatInvestigationDuration(59), '59s');
  assert.equal(formatInvestigationDuration(272), '4m 32s');
});
