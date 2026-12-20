import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS } from '../src/props/catalog.js';
import { createNarrativeSequence } from '../src/narrative/sequence.js';
import { createNarrative } from '../src/narrative/index.js';

function fakeElement() {
  const listeners = new Map();
  const classes = new Set();
  const element = {
    open: false, hidden: false, disabled: false, dataset: {}, style: {}, children: [],
    classList: { add(name) { classes.add(name); }, remove(name) { classes.delete(name); }, contains(name) { return classes.has(name); } },
    addEventListener(name, handler) { listeners.set(name, handler); },
    removeEventListener(name, handler) { if (listeners.get(name) === handler) listeners.delete(name); },
    emit(name, event = {}) { listeners.get(name)?.(event); },
    showModal() { this.open = true; }, close() { this.open = false; }, focus() {},
    replaceChildren(...children) { this.children = children; },
    querySelectorAll(selector) {
      const found = [];
      const visit = (node) => {
        if (selector === '.dialogue-letter' && node.className === 'dialogue-letter') found.push(node);
        node.children?.forEach(visit);
      };
      visit(this);
      return found;
    },
  };
  Object.defineProperty(element, 'textContent', {
    get() { return this.children.length ? this.children.map((child) => child.textContent).join('') : (this._text ?? ''); },
    set(value) { this._text = String(value); this.children = []; },
  });
  return element;
}

function fakeDocument({ reducedMotion = true } = {}) {
  const elements = new Map();
  return {
    defaultView: { matchMedia: () => ({ matches: reducedMotion }), requestAnimationFrame(callback) { callback(); }, setTimeout, clearTimeout },
    querySelector(selector) {
      if (!elements.has(selector)) {
        const element = fakeElement();
        if (selector === '#narrative-about' || selector === '#narrative-tracks') element.hidden = true;
        elements.set(selector, element);
      }
      return elements.get(selector);
    },
    createElement(tag) {
      const element = fakeElement();
      element.tagName = tag;
      element.style.setProperty = function setProperty(name, value) { this[name] = value; };
      return element;
    },
  };
}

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
  const doc = fakeDocument();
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

test('rejected camera-to-dialogue transition is handled by the narrative error callback', async () => {
  const doc = fakeDocument();
  const failure = new TypeError('transition failed');
  const errors = [];
  const narrative = createNarrative({
    document: doc,
    canBegin: () => true,
    onPlay: () => Promise.reject(failure),
    onError: (error) => errors.push(error),
  });
  narrative.play();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(errors, [failure]);
  assert.equal(doc.querySelector('#narrative-ui').open, false);
});

test('dialogue letters fade sequentially, Next reveals immediately, and Skip still bypasses the sequence', () => {
  const doc = fakeDocument({ reducedMotion: false });
  const narrative = createNarrative({ document: doc, canBegin: () => true });
  const message = doc.querySelector('#narrative-message');
  const next = doc.querySelector('#narrative-next');
  narrative.play();
  assert.equal(message.textContent,
    'When people hear Library and Information Science, they usually think of libraries and librarians.');
  const letters = message.querySelectorAll('.dialogue-letter');
  assert.ok(letters.length > 50);
  assert.equal(letters[0].style['--letter-delay'], '0ms');
  assert.ok(Number.parseInt(letters.at(-1).style['--letter-delay'], 10) > 0);
  next.emit('click');
  assert.equal(narrative.phase, 'introduction');
  assert.equal(letters[0].style.transitionDuration, '0ms');
  assert.notEqual(message.textContent,
    'But LIS goes beyond that. Information is everywhere, and it needs to be organized, managed, preserved, and made accessible in many different settings.');
  next.emit('click');
  assert.equal(message.textContent,
    'But LIS goes beyond that. Information is everywhere, and it needs to be organized, managed, preserved, and made accessible in many different settings.');
  doc.querySelector('#narrative-skip').emit('click');
  assert.equal(narrative.phase, 'investigation');
});

test('six-track introduction animates the track names as individual letters', () => {
  const doc = fakeDocument({ reducedMotion: false });
  const narrative = createNarrative({ document: doc, canBegin: () => true });
  const next = doc.querySelector('#narrative-next');
  narrative.play();
  for (let i = 0; i < 4; i++) { next.emit('click'); next.emit('click'); }
  assert.equal(narrative.phase, 'tracks');
  assert.equal(doc.querySelector('#narrative-ui').classList.contains('is-changing'), false);
  const trackList = doc.querySelector('#narrative-track-list');
  assert.equal(trackList.children.length, 6);
  assert.ok(trackList.querySelectorAll('.dialogue-letter').length > 40);
  assert.ok(Number.parseInt(trackList.querySelectorAll('.dialogue-letter').at(-1).style['--letter-delay'], 10) > 0);
});

test('refreshing a dialogue view does not rebuild or restart its active letter animation', () => {
  const doc = fakeDocument({ reducedMotion: false });
  const narrative = createNarrative({ document: doc, canBegin: () => true });
  const next = doc.querySelector('#narrative-next');
  narrative.play();
  for (let i = 0; i < 4; i++) { next.emit('click'); next.emit('click'); }
  const trackList = doc.querySelector('#narrative-track-list');
  const trackNodes = [...trackList.children];
  narrative.refresh();
  assert.deepEqual(trackList.children, trackNodes);
  next.emit('click');
  next.emit('click');
  assert.equal(narrative.phase, 'instructions');
  assert.equal(doc.querySelector('#narrative-ui').classList.contains('is-changing'), false);
  const message = doc.querySelector('#narrative-message');
  const instructionLetters = [...message.querySelectorAll('.dialogue-letter')];
  narrative.refresh();
  assert.deepEqual(message.querySelectorAll('.dialogue-letter'), instructionLetters);
});

test('success dialogue starts one letter fade and keeps its About transition centered', () => {
  const doc = fakeDocument({ reducedMotion: false });
  const narrative = createNarrative({ document: doc, canBegin: () => true });
  narrative.play();
  doc.querySelector('#narrative-skip').emit('click');
  narrative.conclude();
  const message = doc.querySelector('#narrative-message');
  const successLetters = [...message.querySelectorAll('.dialogue-letter')];
  assert.ok(successLetters.length > 50);
  narrative.refresh();
  assert.deepEqual(message.querySelectorAll('.dialogue-letter'), successLetters);
  for (let i = 0; i < 3; i++) { doc.querySelector('#narrative-next').emit('click'); doc.querySelector('#narrative-next').emit('click'); }
  assert.equal(narrative.phase, 'about');
  const dialog = doc.querySelector('#narrative-ui');
  const content = doc.querySelector('.narrative-content');
  assert.equal(dialog.classList.contains('is-changing'), true);
  assert.equal(dialog.dataset.view, 'conclusion', 'the previous dialogue remains active during its fade out');
  assert.equal(doc.querySelector('#narrative-about').hidden, true);
  content.emit('transitioncancel', { target: content, propertyName: 'opacity' });
  assert.equal(dialog.dataset.view, 'conclusion', 'a cancelled exit cannot start the About entrance');
  content.emit('transitionend', { target: content, propertyName: 'opacity' });
  assert.equal(dialog.dataset.view, 'about');
  assert.equal(doc.querySelector('#narrative-about').hidden, false);
  assert.equal(dialog.classList.contains('is-changing'), false);
});

test('Escape cannot dismiss dialogue or About and strand the narrative UI', () => {
  const doc = fakeDocument();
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

test('failure replaces the prior message and restarts its letter fade entrance', () => {
  const doc = fakeDocument({ reducedMotion: false });
  const narrative = createNarrative({ document: doc, canBegin: () => true });
  narrative.play();
  for (let i = 0; i < 10; i++) {
    doc.querySelector('#narrative-next').emit('click');
    doc.querySelector('#narrative-next').emit('click');
  }
  assert.equal(narrative.phase, 'investigation');
  narrative.fail();
  assert.equal(doc.querySelector('#narrative-message').textContent,
    'You were unable to identify the correct track. The evidence did not lead to the right conclusion.');
  const letters = doc.querySelector('#narrative-message').querySelectorAll('.dialogue-letter');
  assert.ok(letters.length > 50);
  assert.ok(Number.parseInt(letters.at(-1).style['--letter-delay'], 10) > 0);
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
