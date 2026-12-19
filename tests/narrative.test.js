import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../src/props/catalog.js';
import { createNarrativeSequence } from '../src/narrative/sequence.js';
import { createNarrative } from '../src/narrative/index.js';

test('introduction, track list and instructions precede investigation access', () => {
  const sequence = createNarrativeSequence();
  for (let index = 0; index < 4; index++) {
    assert.equal(sequence.phase, 'introduction');
    assert.ok(sequence.view.message);
    assert.equal(sequence.journalAvailable, false);
    sequence.advance();
  }
  assert.equal(sequence.phase, 'tracks');
  assert.deepEqual(sequence.view.tracks, TRACKS);
  sequence.advance();
  for (let index = 0; index < 5; index++) {
    assert.equal(sequence.phase, 'instructions');
    assert.equal(sequence.investigationActive, false);
    assert.equal(sequence.view.button, index === 4 ? 'Begin Investigation' : 'Next');
    sequence.advance();
  }
  assert.equal(sequence.investigationActive, true);
  assert.equal(sequence.journalAvailable, true);
  assert.equal(sequence.view, null);
});

test('conclusion ends at the completed state and never starts another investigation', () => {
  const sequence = createNarrativeSequence();
  assert.equal(sequence.conclude(), false);
  while (!sequence.investigationActive) sequence.advance();
  assert.equal(sequence.conclude(), true);
  for (let index = 0; index < 3; index++) {
    assert.equal(sequence.phase, 'conclusion');
    assert.equal(sequence.journalAvailable, false);
    assert.equal(sequence.view.button, index === 2 ? 'Finish' : 'Next');
    sequence.advance();
  }
  assert.equal(sequence.phase, 'ended');
  assert.equal(sequence.investigationActive, false);
  assert.equal(sequence.journalAvailable, true);
  sequence.resume();
  assert.equal(sequence.investigationActive, true);
});

test('dialogue controls wait for the office and finish without restarting', () => {
  const elements = new Map();
  const doc = {
    querySelector(selector) {
      if (!elements.has(selector)) {
        const listeners = new Map();
        elements.set(selector, {
          open: false, hidden: false,
          addEventListener(name, handler) { listeners.set(name, handler); },
          emit(name, event = {}) { listeners.get(name)?.(event); },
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
  const get = (selector) => doc.querySelector(selector);
  let ready = false;
  let began = 0;
  let finished = 0;
  const narrative = createNarrative({
    document: doc, canBegin: () => ready, onBegin: () => began++, onFinish: () => finished++,
  });
  narrative.start();
  const next = get('#narrative-next');
  assert.equal(get('#narrative-ui').open, true);
  for (let index = 0; index < 4; index++) next.emit('click');
  assert.equal(get('#narrative-tracks').hidden, false);
  assert.equal(get('#narrative-track-list').children.length, 6);
  next.emit('click');
  for (let index = 0; index < 4; index++) next.emit('click');
  assert.equal(next.textContent, 'Begin Investigation');
  assert.equal(next.disabled, true);
  next.emit('click');
  assert.equal(began, 0);
  ready = true;
  narrative.refresh();
  next.emit('click');
  assert.equal(began, 1);
  assert.equal(get('#narrative-ui').open, false);
  narrative.conclude();
  assert.equal(get('#narrative-ui').open, true);
  for (let index = 0; index < 3; index++) next.emit('click');
  assert.equal(finished, 1);
  assert.equal(began, 1);
  assert.equal(narrative.investigationActive, false);
});
