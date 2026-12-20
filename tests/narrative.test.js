import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../src/props/catalog.js';
import { createNarrativeSequence } from '../src/narrative/sequence.js';
import { createNarrative } from '../src/narrative/index.js';

test('menu, introduction, instructions and credits gate investigation access', () => {
  const sequence = createNarrativeSequence();
  assert.equal(sequence.phase, 'menu');
  assert.equal(sequence.journalAvailable, false);
  sequence.play();
  for (let i = 0; i < 4; i++) {
    assert.equal(sequence.phase, 'introduction');
    assert.ok(sequence.view.message);
    assert.equal(sequence.investigationActive, false);
    sequence.advance();
  }
  assert.deepEqual(sequence.view.tracks, TRACKS);
  sequence.advance();
  for (let i = 0; i < 5; i++) {
    assert.equal(sequence.view.button, i === 4 ? 'Begin Investigation' : 'Next');
    sequence.advance();
  }
  assert.equal(sequence.investigationActive, true);
  assert.equal(sequence.conclude(), true);
  for (let i = 0; i < 3; i++) {
    assert.equal(sequence.phase, 'conclusion');
    assert.equal(sequence.journalAvailable, false);
    sequence.advance();
  }
  assert.equal(sequence.view.about, true);
  assert.equal(sequence.view.button, 'Return to Main Menu');
  sequence.mainMenu();
  assert.equal(sequence.phase, 'menu');
});

test('dialogue waits for loading and credits return to the menu', () => {
  const elements = new Map();
  const doc = {
    querySelector(selector) {
      if (!elements.has(selector)) {
        const listeners = new Map();
        elements.set(selector, {
          open: false, hidden: false, dataset: {},
          addEventListener(name, handler) { listeners.set(name, handler); },
          emit(name) { listeners.get(name)?.(); },
          showModal() { this.open = true; },
          close() { this.open = false; },
          focus() {},
          replaceChildren(...children) { this.children = children; },
        });
      }
      return elements.get(selector);
    },
    createElement() { return {}; },
  };
  let ready = false;
  let began = 0;
  let returned = 0;
  const narrative = createNarrative({ document: doc, canBegin: () => ready, onBegin: () => began++, onMenu: () => returned++ });
  narrative.play();
  const next = doc.querySelector('#narrative-next');
  for (let i = 0; i < 9; i++) next.emit('click');
  assert.equal(next.disabled, true);
  next.emit('click');
  assert.equal(began, 0);
  ready = true;
  narrative.refresh();
  next.emit('click');
  assert.equal(began, 1);
  narrative.conclude();
  for (let i = 0; i < 3; i++) next.emit('click');
  assert.equal(doc.querySelector('#narrative-about').hidden, false);
  next.emit('click');
  assert.equal(returned, 1);
  assert.equal(narrative.phase, 'menu');
});

test('dialogue text fades in fully, Next advances, and Skip still bypasses the sequence', () => {
  const elements = new Map();
  const doc = {
    querySelector(selector) {
      if (!elements.has(selector)) {
        const listeners = new Map();
        elements.set(selector, {
          open: false, hidden: false, dataset: {},
          addEventListener(name, handler) { listeners.set(name, handler); },
          emit(name) { listeners.get(name)?.(); },
          showModal() { this.open = true; },
          close() { this.open = false; },
          focus() {},
        });
      }
      return elements.get(selector);
    },
    createElement() { return {}; },
  };
  const narrative = createNarrative({ document: doc, canBegin: () => true });
  const message = doc.querySelector('#narrative-message');
  const next = doc.querySelector('#narrative-next');
  narrative.play();
  assert.equal(message.textContent,
    'When people hear Library and Information Science, they usually think of libraries and librarians.');
  next.emit('click');
  assert.equal(narrative.phase, 'introduction');
  assert.equal(message.textContent,
    'But LIS goes beyond that. Information is everywhere, and it needs to be organized, managed, preserved, and made accessible in many different settings.');
  doc.querySelector('#narrative-skip').emit('click');
  assert.equal(narrative.phase, 'investigation');
});

test('Escape cannot dismiss dialogue or About and strand the narrative UI', () => {
  const elements = new Map();
  const doc = {
    querySelector(selector) {
      if (!elements.has(selector)) {
        const listeners = new Map();
        elements.set(selector, {
          open: false, hidden: false, dataset: {},
          addEventListener(name, handler) { listeners.set(name, handler); },
          emit(name, event = {}) { listeners.get(name)?.(event); },
          showModal() { this.open = true; },
          close() { this.open = false; },
          focus() {}, replaceChildren() {},
        });
      }
      return elements.get(selector);
    }, createElement() { return {}; },
  };
  const narrative = createNarrative({ document: doc, canBegin: () => true });
  const dialog = doc.querySelector('#narrative-ui');
  narrative.play();
  const escape = () => {
    let prevented = false;
    let stopped = false;
    dialog.emit('keydown', {
      key: 'Escape', preventDefault() { prevented = true; }, stopPropagation() { stopped = true; },
    });
    assert.equal(prevented, true);
    assert.equal(stopped, true);
    assert.equal(dialog.open, true);
  };
  escape();
  escape();
  for (let i = 0; i < 10; i++) doc.querySelector('#narrative-next').emit('click');
  assert.equal(narrative.phase, 'investigation');
  narrative.conclude();
  for (let i = 0; i < 3; i++) doc.querySelector('#narrative-next').emit('click');
  assert.equal(narrative.phase, 'about');
  assert.equal(dialog.open, true);
  escape();
  escape();
});

test('failure replaces the prior message and restarts its fade entrance', () => {
  const elements = new Map();
  const frames = [];
  const classes = new Set();
  const doc = {
    defaultView: { matchMedia: () => ({ matches: false }), requestAnimationFrame(callback) { frames.push(callback); } },
    querySelector(selector) {
      if (!elements.has(selector)) {
        const listeners = new Map();
        elements.set(selector, {
          open: false, hidden: false, dataset: {},
          classList: {
            add(name) { classes.add(name); },
            remove(name) { classes.delete(name); },
          },
          addEventListener(name, handler) { listeners.set(name, handler); },
          emit(name, event = {}) { listeners.get(name)?.(event); },
          showModal() { this.open = true; },
          close() { this.open = false; },
          focus() {}, replaceChildren() {},
        });
      }
      return elements.get(selector);
    }, createElement() { return {}; },
  };
  const narrative = createNarrative({ document: doc, canBegin: () => true });
  narrative.play();
  for (let i = 0; i < 10; i++) doc.querySelector('#narrative-next').emit('click');
  assert.equal(narrative.phase, 'investigation');
  narrative.fail();
  assert.equal(doc.querySelector('#narrative-message').textContent,
    'You were unable to identify the correct track. The evidence did not lead to the right conclusion.');
  assert.ok(classes.has('message-entering'));
  while (frames.length) frames.shift()();
  assert.equal(classes.has('message-entering'), false);
});

test('skip starts a fresh investigation and skips the conclusion to About', () => {
  const sequence = createNarrativeSequence();
  sequence.play();
  sequence.advance();
  assert.equal(sequence.skip(), 'investigation');
  assert.equal(sequence.skip(), 'investigation');
  assert.equal(sequence.conclude(), true);
  assert.equal(sequence.skip(), 'about');
  sequence.mainMenu();
  sequence.play();
  assert.equal(sequence.skip(), 'investigation');
  assert.equal(sequence.fail(), true);
  assert.equal(sequence.phase, 'failure');
  assert.equal(sequence.view.retry, true);
});
