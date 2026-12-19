import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createJournal as createJournalInterface } from '../src/journal/index.js';
import { EVIDENCE_NAMES, createEvidenceStatuses } from '../src/journal/evidence.js';
import { createInteraction } from '../src/interaction/index.js';
import * as THREE from 'three';
import { createInvestigationSession } from '../src/investigation/session.js';
import { TRACKS } from '../src/props/catalog.js';
import { createNarrativeSequence } from '../src/narrative/sequence.js';

const design = readFileSync(new URL('../GAME_DESIGN.md', import.meta.url), 'utf8');
function createJournal(options) {
  const session = createInvestigationSession();
  session.start(TRACKS[0]);
  return createJournalInterface({ design, session, ...options });
}

function journalFixture() {
  const elements = new Map();
  const doc = { activeElement: null };
  function element() {
    const listeners = new Map();
    const attributes = new Map();
    return {
      open: false, hidden: false, innerHTML: '',
      addEventListener(name, handler) { listeners.set(name, [...(listeners.get(name) ?? []), handler]); },
      emit(name, event = {}) { for (const handler of listeners.get(name) ?? []) handler(event); },
      setAttribute(name, value) { attributes.set(name, value); },
      getAttribute(name) { return attributes.get(name); },
      focus() { doc.activeElement = this; },
      classList: { add() {}, remove() {} },
      getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; },
      showModal() { this.open = true; },
      close() { this.open = false; this.emit('close'); },
    };
  }
  doc.querySelector = (selector) => {
    if (!elements.has(selector)) elements.set(selector, element());
    return elements.get(selector);
  };
  const win = element();
  function key(key, extra = {}) {
    let prevented = false;
    win.emit('keydown', { key, preventDefault() { prevented = true; }, ...extra });
    return prevented;
  }
  return { doc, win, get: doc.querySelector, key };
}

test('journal opens and closes with keyboard and visible controls', () => {
  const { doc, win, get, key } = journalFixture();
  const journal = createJournal({ document: doc, window: win });
  get('#journal-open').focus();
  assert.equal(key('j'), true);
  assert.equal(journal.isOpen, true);
  assert.equal(doc.activeElement, get('#evidence-tab'));
  key('J');
  assert.equal(journal.isOpen, false);
  assert.equal(doc.activeElement, get('#journal-open'));
  get('#journal-open').emit('click');
  assert.equal(journal.isOpen, true);
  key('Escape');
  assert.equal(journal.isOpen, false);
  get('#journal-open').emit('click');
  get('#journal-close').emit('click');
  assert.equal(journal.isOpen, false);
});

function evidenceControls(get) {
  const list = get('#journal-evidence');
  const rows = [...list.innerHTML.matchAll(/<li[^>]*data-evidence="(\d+)"[^>]*>([\s\S]*?)<\/li>/g)].map((match) => {
    const status = { textContent: match[2].match(/aria-live="polite">([^<]+)/)[1] };
    const row = {
      dataset: { evidence: match[1] },
      querySelector: () => status,
      querySelectorAll: () => buttons,
    };
    const buttons = [...match[2].matchAll(/data-status="([^"]+)" aria-pressed="([^"]+)"/g)].map((button) => ({
      dataset: { status: button[1] },
      pressed: button[2],
      closest(selector) { return selector === '[data-evidence]' ? row : this; },
      setAttribute(_name, value) { this.pressed = value; },
    }));
    return { status, buttons };
  });
  list.contains = (button) => rows.some((row) => row.buttons.includes(button));
  return {
    rows,
    choose(index, value) {
      const button = rows[index].buttons.find((entry) => entry.dataset.status === value);
      list.emit('click', { target: button });
    },
  };
}

function trackControls(get) {
  const list = get('#journal-tracks');
  const choices = [...list.innerHTML.matchAll(/data-track-index="(\d+)" aria-pressed="([^"]+)"/g)].map((match) => {
    const label = { textContent: '' };
    return {
      dataset: { trackIndex: match[1] }, pressed: match[2],
      closest() { return this; },
      setAttribute(_name, value) { this.pressed = value; },
      querySelector: () => label,
    };
  });
  list.contains = (choice) => choices.includes(choice);
  list.querySelectorAll = () => choices;
  return { choices, choose(index) { list.emit('click', { target: choices[index] }); } };
}

test('track selection, submission and completion use the session independently of deductions', () => {
  const { doc, win, get } = journalFixture();
  const session = createInvestigationSession();
  session.start(TRACKS[0]);
  let journal;
  journal = createJournal({ document: doc, window: win, session, onNewInvestigation() {
    session.start(TRACKS[1]);
    journal.resetEvidence();
    return true;
  } });
  const evidence = evidenceControls(get);
  evidence.choose(0, 'confirmed');
  const originalResults = get('#journal-tracks').innerHTML;
  assert.equal((originalResults.match(/data-track-status="eliminated"/g) ?? []).length, 2);
  const tracks = trackControls(get);
  get('#journal-open').emit('click');
  get('#submit-answer').emit('click');
  assert.equal(session.completed, false);
  assert.match(get('#submission-feedback').textContent, /Select a track/);
  for (let index = 0; index < TRACKS.length; index++) {
    tracks.choose(index);
    assert.equal(session.selected, TRACKS[index]);
    assert.equal(tracks.choices.filter((choice) => choice.pressed === 'true').length, 1);
  }
  assert.equal(get('#journal-tracks').innerHTML, originalResults);
  tracks.choose(0);
  get('#submit-answer').emit('click');
  assert.equal(session.result, 'success');
  assert.equal(get('#result-title').textContent, 'Answer correct');
  assert.equal(get('#journal-result').hidden, false);
  evidence.choose(1, 'crossed-off');
  tracks.choose(5);
  assert.equal(session.selected, TRACKS[0]);
  assert.equal(evidence.rows[1].status.textContent, 'Unmarked');
  get('#result-new-investigation').emit('click');
  assert.equal(session.completed, false);
  assert.equal(session.selected, null);
  assert.equal(journal.isOpen, false);
  assert.equal(get('#track-summary').textContent, '6 of 6 tracks possible.');
  assert.deepEqual(evidenceControls(get).rows.map((row) => row.status.textContent), Array(5).fill('Unmarked'));
});

test('incorrect submission shows no target or explanation', () => {
  const { doc, win, get } = journalFixture();
  const session = createInvestigationSession();
  session.start(TRACKS[3]);
  createJournal({ document: doc, window: win, session });
  const tracks = trackControls(get);
  tracks.choose(0);
  get('#submit-answer').emit('click');
  assert.equal(session.result, 'incorrect');
  assert.equal(get('#result-title').textContent, 'Answer incorrect');
  assert.equal(get('#result-message').textContent, 'The investigation has ended.');
  assert.ok(!get('#result-message').textContent.includes(TRACKS[3]));
});

test('journal access follows the narrative and only a correct answer starts the conclusion', () => {
  for (const correct of [true, false]) {
    const { doc, win, get, key } = journalFixture();
    const sequence = createNarrativeSequence();
    const session = createInvestigationSession();
    session.start(TRACKS[0]);
    const journal = createJournal({
      document: doc, window: win, session,
      canOpen: () => sequence.journalAvailable,
      onCompleted: () => sequence.conclude(),
    });
    get('#journal-open').emit('click');
    key('j');
    assert.equal(journal.isOpen, false);
    while (!sequence.investigationActive) sequence.advance();
    get('#journal-open').emit('click');
    assert.equal(journal.isOpen, true);
    trackControls(get).choose(correct ? 0 : 1);
    get('#submit-answer').emit('click');
    assert.equal(session.completed, true);
    assert.equal(sequence.phase, correct ? 'conclusion' : 'investigation');
    assert.equal(journal.isOpen, !correct);
  }
});

test('manual decisions stay independent and survive tabs and reopening until reset', () => {
  const { doc, win, get } = journalFixture();
  const journal = createJournal({ document: doc, window: win });
  const controls = evidenceControls(get);
  assert.deepEqual(controls.rows.map((row) => row.status.textContent), Array(5).fill('Unmarked'));
  controls.choose(0, 'confirmed');
  assert.equal(controls.rows[0].status.textContent, 'Confirmed');
  assert.equal(controls.rows[1].status.textContent, 'Unmarked');
  controls.choose(1, 'confirmed');
  controls.choose(2, 'crossed-off');
  controls.choose(3, 'crossed-off');
  controls.choose(0, 'unmarked');
  assert.deepEqual(controls.rows.map((row) => row.status.textContent),
    ['Unmarked', 'Confirmed', 'Crossed Off', 'Crossed Off', 'Unmarked']);
  assert.equal(controls.rows[0].buttons[0].pressed, 'true');
  get('#tracks-tab').emit('click');
  get('#journal-open').emit('click');
  get('#journal-close').emit('click');
  get('#journal-open').emit('click');
  get('#evidence-tab').emit('click');
  assert.equal(controls.rows[1].status.textContent, 'Confirmed');
  assert.equal(controls.rows[2].status.textContent, 'Crossed Off');
  journal.resetEvidence();
  assert.deepEqual(evidenceControls(get).rows.map((row) => row.status.textContent), Array(5).fill('Unmarked'));
});

test('track results update live, persist across journal navigation and reset', () => {
  const { doc, win, get } = journalFixture();
  const journal = createJournal({ document: doc, window: win });
  const controls = evidenceControls(get);
  const tracks = get('#journal-tracks');
  const summary = get('#track-summary');
  assert.equal((tracks.innerHTML.match(/data-track-status="possible"/g) ?? []).length, 6);
  controls.choose(0, 'confirmed');
  controls.choose(1, 'confirmed');
  assert.equal((tracks.innerHTML.match(/data-track-status="possible"/g) ?? []).length, 2);
  controls.choose(3, 'confirmed');
  assert.equal((tracks.innerHTML.match(/data-track-status="eliminated"/g) ?? []).length, 6);
  assert.equal(summary.textContent, 'No tracks match your evidence decisions.');
  get('#tracks-tab').emit('click');
  get('#journal-open').emit('click');
  get('#journal-close').emit('click');
  get('#journal-open').emit('click');
  assert.equal(summary.textContent, 'No tracks match your evidence decisions.');
  get('#evidence-tab').emit('click');
  controls.choose(3, 'unmarked');
  assert.equal(summary.textContent, '2 of 6 tracks possible.');
  journal.resetEvidence();
  assert.equal((tracks.innerHTML.match(/data-track-status="possible"/g) ?? []).length, 6);
  assert.equal(summary.textContent, '6 of 6 tracks possible.');
});

test('inspecting a clue leaves journal decisions unchanged', () => {
  const { doc, win, get } = journalFixture();
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
  globalThis.document = doc;
  globalThis.window = win;
  try {
    createJournal({ document: doc, window: win });
    const controls = evidenceControls(get);
    controls.choose(0, 'crossed-off');
    const root = new THREE.Group();
    const clue = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    clue.position.z = -3;
    clue.userData = { type: 'track', label: 'A ledger' };
    root.add(clue);
    const canvas = get('#office');
    let completed = true;
    const interaction = createInteraction({
      root, props: new Map(), camera: new THREE.PerspectiveCamera(90, 1), canvas,
      scene: new THREE.Scene(), effects: { highlight() {} },
      isInteractionBlocked: () => completed,
      inspectionFactory: () => ({ render() {}, dispose() {} }),
    });
    const pointer = { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 50, clientY: 50 };
    get('#inspection-ui').hidden = true;
    canvas.emit('pointerdown', pointer);
    canvas.emit('pointerup', pointer);
    win.emit('keydown', { key: 'e' });
    assert.equal(get('#inspection-ui').hidden, true);
    completed = false;
    canvas.emit('pointermove', pointer);
    interaction.update(0.04);
    canvas.emit('pointerdown', pointer);
    canvas.emit('pointerup', pointer);
    assert.equal(get('#inspection-ui').hidden, false);
    assert.deepEqual(controls.rows.map((row) => row.status.textContent),
      ['Crossed Off', 'Unmarked', 'Unmarked', 'Unmarked', 'Unmarked']);
  } finally {
    globalThis.document = oldDocument;
    globalThis.window = oldWindow;
  }
});

test('evidence store accepts every combination and resets all clues', () => {
  const statuses = createEvidenceStatuses();
  for (const name of EVIDENCE_NAMES) assert.equal(statuses.get(name), 'unmarked');
  for (const name of EVIDENCE_NAMES) statuses.set(name, 'confirmed');
  for (const name of EVIDENCE_NAMES) assert.equal(statuses.get(name), 'confirmed');
  for (const name of EVIDENCE_NAMES) statuses.set(name, 'crossed-off');
  statuses.reset();
  for (const name of EVIDENCE_NAMES) assert.equal(statuses.get(name), 'unmarked');
  assert.throws(() => statuses.set('Unknown', 'confirmed'));
  assert.throws(() => statuses.set('Ledger', 'unknown'));
});

test('shortcuts respect text input, modifiers and active inspection', () => {
  const { doc, win, key, get } = journalFixture();
  let allowed = false;
  const journal = createJournal({ document: doc, window: win, canOpen: () => allowed });
  get('#journal-open').emit('click');
  assert.equal(journal.isOpen, false);
  key('j');
  assert.equal(journal.isOpen, false);
  allowed = true;
  assert.equal(key('j', { target: { closest: () => ({}) } }), false);
  assert.equal(key('j', { ctrlKey: true }), false);
  assert.equal(key('j', { repeat: true }), false);
  assert.equal(journal.isOpen, false);
});

test('tabs show all entries and evidence controls', () => {
  const { doc, win, get } = journalFixture();
  createJournal({ document: doc, window: win });
  const evidence = get('#journal-evidence').innerHTML;
  const tracks = get('#journal-tracks').innerHTML;
  for (const name of ['Ledger', 'Audit Trail', 'Statistical Report', 'Membership Agreement', 'Preservation Sleeve']) {
    assert.ok(evidence.includes(name));
  }
  for (const name of ['Librarianship', 'Archiving', 'Information Technology', 'Health Information', 'Legal Information', 'Finance']) {
    assert.ok(tracks.includes(name));
  }
  assert.equal((evidence.match(/class="journal-status" aria-live="polite">Unmarked/g) ?? []).length, 5);
  assert.equal((evidence.match(/data-status="confirmed"/g) ?? []).length, 5);
  assert.equal((evidence.match(/data-status="crossed-off"/g) ?? []).length, 5);
  assert.equal((tracks.match(/Possible/g) ?? []).length, 6);
  get('#tracks-tab').emit('click');
  assert.equal(get('#evidence-panel').hidden, true);
  assert.equal(get('#tracks-panel').hidden, false);
  assert.equal(get('#tracks-tab').getAttribute('aria-selected'), 'true');
  get('#tracks-tab').emit('keydown', { key: 'ArrowLeft', preventDefault() {} });
  assert.equal(get('#evidence-panel').hidden, false);
  assert.equal(doc.activeElement, get('#evidence-tab'));
});

test('notebook layout declares viewport bounds and mobile scrolling', () => {
  const css = readFileSync(new URL('../src/journal/journal.css', import.meta.url), 'utf8');
  assert.match(css, /max-height: calc\(100dvh - 2rem\)/);
  assert.match(css, /\.journal-page\s*\{[^}]*overflow: auto/);
  const mobile = css.slice(css.indexOf('@media (max-width: 680px)'));
  assert.match(mobile, /width: calc\(100% - 1rem\)/);
  assert.match(mobile, /flex-direction: column/);
  assert.match(mobile, /min-height: 44px/);
});

test('notebook size rules fit common desktop and mobile viewports', () => {
  const css = readFileSync(new URL('../src/journal/journal.css', import.meta.url), 'utf8');
  assert.match(css, /width: min\(920px, calc\(100% - 2rem\)\)/);
  assert.match(css, /height: min\(660px, calc\(100dvh - 3.5rem\)\)/);
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1440, 900]]) {
    const mobile = width <= 680;
    const bookWidth = mobile ? width - 16 : Math.min(920, width - 32);
    const bookHeight = Math.min(660, height - (mobile ? 28 : 56));
    assert.ok(bookWidth > 0 && bookWidth <= width);
    assert.ok(bookHeight > 0 && bookHeight < height);
  }
});
