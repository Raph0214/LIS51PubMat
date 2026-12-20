import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createJournal } from '../src/journal/index.js';
import { EVIDENCE_NAMES, EVIDENCE_STATUSES } from '../src/journal/evidence.js';
import { createInvestigationSession } from '../src/investigation/session.js';
import { TRACKS } from '../src/props/catalog.js';

const design = readFileSync(new URL('../GAME_DESIGN.md', import.meta.url), 'utf8');

function fixture(options = {}) {
  const elements = new Map();
  function element() {
    const handlers = new Map();
    return {
      open: false, hidden: false, innerHTML: '', textContent: '',
      addEventListener(name, callback) { handlers.set(name, callback); },
      emit(name, event = {}) { handlers.get(name)?.(event); },
      show() { this.open = true; },
      close() { this.open = false; this.emit('close'); },
      focus() {},
      setAttribute(name, value) { this[name] = value; },
      contains() { return true; },
      querySelector() { return element(); },
    };
  }
  const get = (name) => {
    if (!elements.has(name)) elements.set(name, element());
    return elements.get(name);
  };
  const doc = { querySelector: get, activeElement: null };
  const win = element();
  const session = createInvestigationSession();
  session.start(TRACKS[0]);
  const journal = createJournal({ design, session, document: doc, window: win, ...options });
  function mark(index, status) {
    const label = {};
    const actions = EVIDENCE_STATUSES.map(({ value }) => ({
      dataset: { status: value }, setAttribute() {},
    }));
    const row = {
      dataset: { evidence: String(index) },
      querySelector: () => label, querySelectorAll: () => actions,
    };
    const button = actions.find((entry) => entry.dataset.status === status);
    button.closest = () => row;
    get('#journal-evidence').emit('click', { target: { closest: () => button } });
  }
  function choose(index) {
    const button = { dataset: { trackIndex: String(index) }, disabled: false };
    get('#journal-tracks').emit('click', { target: { closest: () => button } });
  }
  return { get, win, session, journal, mark, choose };
}

test('journal is nonmodal, preserves decisions when reopened, and uses the new evidence terms', () => {
  const { get, win, journal, mark } = fixture();
  assert.deepEqual(EVIDENCE_STATUSES.map((status) => status.label), ['Unmarked', 'Confirmed', 'Eliminated']);
  for (const name of EVIDENCE_NAMES) assert.ok(get('#journal-evidence').innerHTML.includes(name));
  get('#journal-open').emit('click');
  assert.equal(journal.isOpen, true);
  mark(0, 'confirmed');
  const results = get('#journal-tracks').innerHTML;
  get('#journal-close').emit('click');
  win.emit('keydown', { key: 'j', preventDefault() {} });
  assert.equal(journal.isOpen, true);
  assert.equal(get('#journal-tracks').innerHTML, results);
  assert.match(get('#journal-tracks').innerHTML, /disabled/);
  win.emit('keydown', { key: 'Escape', preventDefault() {} });
  assert.equal(journal.isOpen, false);
});

test('journal button and keyboard toggle the same state and expanded hint', () => {
  const { get, win, journal } = fixture();
  const button = get('#journal-open');
  button.emit('click');
  assert.equal(journal.isOpen, true);
  assert.equal(button['aria-expanded'], 'true');
  button.emit('click');
  assert.equal(journal.isOpen, false);
  assert.equal(button['aria-expanded'], 'false');
  win.emit('keydown', { key: 'j', preventDefault() {} });
  assert.equal(journal.isOpen, true);
  win.emit('keydown', { key: 'j', preventDefault() {} });
  assert.equal(journal.isOpen, false);
});

test('journal access is gated until the investigation begins', () => {
  let available = false;
  const { journal, get, win } = fixture({ canOpen: () => available });
  get('#journal-open').emit('click');
  win.emit('keydown', { key: 'j', preventDefault() {} });
  assert.equal(journal.isOpen, false);
  available = true;
  get('#journal-open').emit('click');
  assert.equal(journal.isOpen, true);
});

test('eliminated tracks cannot be selected and a conflicting change clears selection', () => {
  const { session, mark, choose, get, journal } = fixture();
  choose(0);
  assert.equal(session.selected, TRACKS[0]);
  mark(0, 'eliminated');
  assert.equal(session.selected, null);
  choose(0);
  assert.equal(session.selected, null);
  choose(2);
  assert.equal(session.selected, TRACKS[2]);
  mark(0, 'confirmed');
  assert.equal(session.selected, null);
  mark(1, 'confirmed');
  mark(3, 'confirmed');
  assert.equal(get('#submit-answer').disabled, true);
  session.start(TRACKS[1]);
  journal.resetEvidence();
  assert.match(get('#track-summary').textContent, /6 of 6/);
  assert.equal(get('#submit-answer').disabled, false);
});

test('submission closes the journal and reports the actual outcome', () => {
  for (const correct of [true, false]) {
    let outcome;
    const { session, choose, get, journal } = fixture({ onCompleted: (result) => { outcome = result; } });
    journal.open();
    get('#submit-answer').emit('click');
    assert.equal(session.completed, false);
    choose(correct ? 0 : 1);
    get('#submit-answer').emit('click');
    assert.equal(session.result, correct ? 'success' : 'incorrect');
    assert.equal(outcome, correct ? 'success' : 'incorrect');
    assert.equal(journal.isOpen, false);
  }
});

test('evidence can be revised freely and reset after a new investigation', () => {
  const { session, mark, get, journal } = fixture();
  mark(0, 'confirmed');
  mark(1, 'confirmed');
  mark(2, 'eliminated');
  mark(3, 'eliminated');
  mark(0, 'confirmed');
  assert.match(get('#track-summary').textContent, /tracks? possible|No tracks/);
  session.start(TRACKS[3]);
  journal.resetEvidence();
  assert.equal((get('#journal-evidence').innerHTML.match(/aria-live="polite">Unmarked/g) ?? []).length, 5);
  assert.match(get('#track-summary').textContent, /6 of 6/);
  assert.equal(session.selected, null);
});

test('evidence controls toggle and replace each other', () => {
  const { mark, get } = fixture();
  const html = get('#journal-evidence').innerHTML;
  assert.equal((html.match(/<button/g) ?? []).length, 10);
  assert.doesNotMatch(html, />Clear</);
  mark(0, 'confirmed');
  mark(0, 'eliminated');
  mark(0, 'eliminated');
  assert.match(get('#track-summary').textContent, /6 of 6/);
});

test('journal state changes emit one consolidated snapshot with direct and indirect changes', () => {
  const events = [];
  const { mark, choose } = fixture({ onStateChange: (event) => events.push(event) });
  mark(0, 'confirmed');
  mark(0, 'confirmed');
  mark(0, 'eliminated');
  mark(0, 'eliminated');
  mark(0, 'confirmed');
  mark(0, 'eliminated');
  mark(0, 'confirmed');
  mark(0, 'confirmed');
  assert.equal(events.length, 8);
  assert.ok(events.every(({ directItem }) => directItem.section === 'evidence' && directItem.name === 'Ledger'));
  assert.deepEqual(events.map(({ evidenceStatuses }) => evidenceStatuses.Ledger), [
    'confirmed', 'unmarked', 'eliminated', 'unmarked', 'confirmed', 'eliminated', 'confirmed', 'unmarked',
  ]);
  assert.deepEqual(events.at(-1).evidenceStatuses, {
    Ledger: 'unmarked', 'Audit Trail': 'unmarked', 'Statistical Report': 'unmarked',
    'Membership Agreement': 'unmarked', 'Preservation Sleeve': 'unmarked',
  });
  assert.deepEqual(events[0].evidenceStatuses, {
    Ledger: 'confirmed', 'Audit Trail': 'unmarked', 'Statistical Report': 'unmarked',
    'Membership Agreement': 'unmarked', 'Preservation Sleeve': 'unmarked',
  });
  assert.equal(Object.keys(events[0].trackStatuses).length, TRACKS.length);
  assert.equal(Object.values(events[0].trackStatuses).includes('selected'), false);

  choose(1);
  choose(2);
  choose(2);
  const selectionEvents = events.slice(8);
  assert.equal(events.length, 11);
  assert.deepEqual(selectionEvents.map(({ selectedTrack }) => selectedTrack), [TRACKS[1], TRACKS[2], null]);
  assert.ok(selectionEvents.every(({ directItem, evidenceStatuses }) => directItem.section === 'tracks' && evidenceStatuses.Ledger === 'unmarked'));
  assert.deepEqual(selectionEvents[0].trackStatuses, {
    Librarianship: 'possible', Archiving: 'selected', 'Information Technology': 'possible',
    'Health Information': 'possible', 'Legal Information': 'possible', Finance: 'possible',
  });
  assert.equal(Object.values(selectionEvents[2].trackStatuses).includes('selected'), false);
});

test('opening the journal cleans up inspection immediately and only once', () => {
  let cleaned = 0;
  const { journal } = fixture({ onOpen: () => cleaned++ });
  journal.open();
  assert.equal(cleaned, 1);
  journal.open();
  journal.close();
  journal.close();
  assert.equal(cleaned, 1);
});

test('evidence updates report the post-deduction track state after clearing a newly eliminated selection', () => {
  const journalEvents = [];
  const { mark, choose } = fixture({ onStateChange: (event) => journalEvents.push(event) });
  choose(TRACKS.indexOf('Information Technology'));
  mark(0, 'confirmed');
  const update = journalEvents.at(-1);
  assert.equal(update.selectedTrack, null);
  assert.equal(update.trackStatuses['Information Technology'], 'eliminated');
  assert.equal(Object.values(update.trackStatuses).includes('selected'), false);
  assert.deepEqual(update.changedTracks, ['Information Technology', 'Legal Information']);
});
