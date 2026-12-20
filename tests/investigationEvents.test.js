import test from 'node:test';
import assert from 'node:assert/strict';
import { createInvestigationEvents, formatInvestigationDuration } from '../src/telemetry/investigationEvents.js';

test('active restart emits ended followed by started and starts a fresh timer', () => {
  const events = [];
  let time = 10_000;
  const logger = createInvestigationEvents({ emit: (...event) => events.push(event), now: () => time });
  const initialState = {
    evidenceStatuses: { Ledger: 'unmarked' },
    selectedTrack: null,
    trackStatuses: { Finance: 'possible' },
  };
  const previousState = {
    evidenceStatuses: { Ledger: 'confirmed' },
    selectedTrack: 'Finance',
    trackStatuses: { Finance: 'selected' },
  };
  logger.start('Finance', initialState);
  time += 272_000;
  logger.updateState(previousState);
  logger.start('Archiving', { evidenceStatuses: { Ledger: 'unmarked' }, selectedTrack: null, trackStatuses: {} });
  time += 61_000;
  assert.deepEqual(events, [
    ['investigation_started', { targetTrack: 'Finance' }],
    ['investigation_ended', { targetTrack: 'Finance', ...previousState, durationSeconds: 272 }],
    ['investigation_started', { targetTrack: 'Archiving' }],
  ]);
  assert.equal(logger.active, true);
  assert.deepEqual(logger.end(), {
    targetTrack: 'Archiving', evidenceStatuses: { Ledger: 'unmarked' }, selectedTrack: null,
    trackStatuses: {}, durationSeconds: 61,
  });
});

test('completion logs exactly once with actual outcome, evidence snapshot, and duration', () => {
  const events = [];
  let time = 0;
  const logger = createInvestigationEvents({ emit: (...event) => events.push(event), now: () => time });
  const evidenceStatuses = { Ledger: 'confirmed' };
  logger.start('Librarianship');
  time = 94_000;
  const trackStatuses = { Finance: 'selected' };
  const completed = logger.complete({ result: 'incorrect', selectedTrack: 'Finance', evidenceStatuses, trackStatuses });
  assert.deepEqual(completed, {
    result: 'incorrect', targetTrack: 'Librarianship', selectedTrack: 'Finance', evidenceStatuses, trackStatuses, durationSeconds: 94,
  });
  assert.equal(logger.complete({ result: 'incorrect', selectedTrack: 'Finance', evidenceStatuses, trackStatuses }), false);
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
      result, selectedTrack: result === 'correct' ? 'Finance' : 'Archiving', evidenceStatuses: {}, trackStatuses: {},
    });
    assert.equal(events.filter(([name]) => name === 'investigation_completed').length, 1);
    assert.equal(events.some(([name]) => name === 'answer_correct' || name === 'answer_incorrect'), false);
  }
});

test('abandonment ends only an active investigation and later start emits no restart event', () => {
  const events = [];
  let time = 500;
  const logger = createInvestigationEvents({ emit: (...event) => events.push(event), now: () => time });
  const state = { evidenceStatuses: { Ledger: 'eliminated' }, selectedTrack: null, trackStatuses: { Finance: 'eliminated' } };
  logger.start('Health Information', state);
  time += 4_000;
  assert.deepEqual(logger.end(), { targetTrack: 'Health Information', ...state, durationSeconds: 4 });
  assert.equal(logger.end(), false);
  logger.start('Legal Information');
  assert.deepEqual(events.map(([event]) => event), [
    'investigation_started', 'investigation_ended', 'investigation_started',
  ]);
});

test('a completed investigation is not ended again before a fresh start', () => {
  const events = [];
  const logger = createInvestigationEvents({ emit: (...event) => events.push(event), now: () => 0 });
  logger.start('Finance');
  logger.complete({ result: 'correct', selectedTrack: 'Finance', evidenceStatuses: {}, trackStatuses: {} });
  logger.start('Archiving');
  assert.deepEqual(events.map(([event]) => event), [
    'investigation_started', 'investigation_completed', 'investigation_started',
  ]);
});

test('the first investigation emits only investigation_started', () => {
  const events = [];
  const logger = createInvestigationEvents({ emit: (name) => events.push(name), now: () => 0 });
  logger.start('Finance');
  assert.deepEqual(events, ['investigation_started']);
});

test('investigation durations use readable minutes and seconds', () => {
  assert.equal(formatInvestigationDuration(0), '0s');
  assert.equal(formatInvestigationDuration(59), '59s');
  assert.equal(formatInvestigationDuration(272), '4m 32s');
});
