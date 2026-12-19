import test from 'node:test';
import assert from 'node:assert/strict';
import { createMenus } from '../src/menus/index.js';

test('pause confirmations and menu preserve the current session until confirmed', () => {
  const elements = new Map();
  function element() {
    const handlers = new Map();
    return {
      hidden: false, disabled: false,
      addEventListener(name, callback) { handlers.set(name, callback); },
      emit(name, event = {}) { handlers.get(name)?.(event); },
      querySelector() { return { focus() {} }; },
      focus() {},
    };
  }
  const get = (name) => {
    if (!elements.has(name)) elements.set(name, element());
    return elements.get(name);
  };
  const win = element();
  let restarts = 0;
  let returns = 0;
  let plays = 0;
  let abouts = 0;
  let allowed = false;
  let keyboardAllowed = true;
  let pauses = 0;
  let journalOpen;
  const menus = createMenus({
    document: { querySelector: get }, window: win, canPause: () => allowed,
    canPauseFromKeyboard: () => keyboardAllowed,
    onPause: () => { pauses++; journalOpen = false; },
    onRestart: () => { restarts++; return true; },
    onMenu: () => { returns++; menus.mainMenu(); },
    onAbout: () => { abouts++; },
  });
  menus.bindPlay(() => { plays++; menus.game(); });
  const action = (name) => get('#pause-menu').emit('click', { target: { closest: () => ({ dataset: { action: name } }) } });
  const escape = () => win.emit('keydown', { key: 'Escape', preventDefault() {} });
  assert.equal(menus.isMenu, true);
  get('#about-game').emit('click');
  assert.equal(abouts, 1);
  assert.equal(get('#main-menu').hidden, true);
  menus.mainMenu();
  get('#play-game').emit('click');
  assert.equal(plays, 1);
  escape();
  assert.equal(menus.isPaused, false);
  allowed = true;
  keyboardAllowed = false;
  escape();
  assert.equal(menus.isPaused, false);
  journalOpen = true;
  get('#pause-open').emit('click');
  assert.equal(menus.isPaused, true);
  assert.equal(pauses, 1);
  assert.equal(journalOpen, false);
  action('resume');
  keyboardAllowed = true;
  escape();
  assert.equal(menus.isPaused, true);
  action('controls');
  assert.equal(get('#pause-details').hidden, true);
  action('restart');
  action('back');
  assert.equal(restarts, 0);
  action('restart');
  action('confirm');
  assert.equal(restarts, 1);
  assert.equal(menus.isPaused, false);
  escape();
  action('menu');
  assert.equal(returns, 0);
  action('confirm');
  assert.equal(returns, 1);
  assert.equal(menus.isMenu, true);
});
