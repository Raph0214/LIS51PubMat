import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createJournal } from '../src/journal/index.js';

function journalFixture() {
  const elements = new Map();
  const doc = { activeElement: null };
  function element() {
    const listeners = new Map();
    const attributes = new Map();
    return {
      open: false, hidden: false, innerHTML: '',
      addEventListener(name, handler) { listeners.set(name, handler); },
      emit(name, event = {}) { listeners.get(name)?.(event); },
      setAttribute(name, value) { attributes.set(name, value); },
      getAttribute(name) { return attributes.get(name); },
      focus() { doc.activeElement = this; },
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

test('tabs show all entries with read only status placeholders', () => {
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
  assert.equal((evidence.match(/Unmarked/g) ?? []).length, 5);
  assert.equal((tracks.match(/Unmarked/g) ?? []).length, 6);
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
