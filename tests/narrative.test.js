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
  for (let i = 0; i < 9; i++) {
    narrative.update(5);
    next.emit('click');
  }
  assert.equal(next.disabled, true);
  next.emit('click');
  assert.equal(began, 0);
  ready = true;
  narrative.refresh();
  narrative.update(5);
  next.emit('click');
  assert.equal(began, 1);
  narrative.conclude();
  for (let i = 0; i < 3; i++) {
    narrative.update(5);
    next.emit('click');
  }
  assert.equal(doc.querySelector('#narrative-about').hidden, false);
  next.emit('click');
  assert.equal(returned, 1);
  assert.equal(narrative.phase, 'menu');
});

test('dialogue types text, Next reveals it immediately, and Skip still bypasses the sequence', () => {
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
  assert.equal(message.textContent, '');
  narrative.update(0.25);
  assert.ok(message.textContent.length > 0);
  const typedSoFar = message.textContent;
  next.emit('click');
  assert.equal(narrative.phase, 'introduction');
  assert.notEqual(message.textContent, typedSoFar);
  assert.ok(message.textContent.startsWith(typedSoFar));
  assert.equal(message.textContent.length,
    'When people hear Library and Information Science, they usually think of libraries and librarians.'.length);
  doc.querySelector('#narrative-skip').emit('click');
  assert.equal(narrative.phase, 'investigation');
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
