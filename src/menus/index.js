export function createMenus({ document: doc = document, window: win = window, canPause, canPauseFromKeyboard = () => true, onPause, onRestart, onMenu, onAbout }) {
  const main = doc.querySelector('#main-menu');
  const play = doc.querySelector('#play-game');
  const pause = doc.querySelector('#pause-menu');
  const options = doc.querySelector('#pause-options');
  const details = doc.querySelector('#pause-details');
  let screen = 'menu';
  let detail = null;
  let startGame;
  const reducedMotion = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const transitions = new WeakMap();

  function show(element) {
    const state = transitions.get(element) ?? { token: 0, timer: null, listener: null };
    state.token++;
    if (state.timer) win.clearTimeout(state.timer);
    if (state.listener) element.removeEventListener('transitionend', state.listener);
    transitions.set(element, state);
    element.hidden = false;
    element.inert = false;
    if (element.dataset) element.dataset.transition = 'entering';
    if (reducedMotion || !win.requestAnimationFrame) {
      if (element.dataset) element.dataset.transition = 'visible';
      return;
    }
    const token = state.token;
    win.requestAnimationFrame(() => {
      if (state.token === token && element.dataset) element.dataset.transition = 'visible';
    });
  }

  function hide(element) {
    if (element.hidden) return;
    const state = transitions.get(element) ?? { token: 0, timer: null, listener: null };
    state.token++;
    if (state.timer) win.clearTimeout(state.timer);
    if (state.listener) element.removeEventListener('transitionend', state.listener);
    transitions.set(element, state);
    element.inert = true;
    if (reducedMotion || !win.requestAnimationFrame) {
      element.hidden = true;
      if (element.dataset) delete element.dataset.transition;
      return;
    }
    if (element.dataset) element.dataset.transition = 'leaving';
    const token = state.token;
    const finish = () => {
      if (state.token !== token) return;
      element.removeEventListener('transitionend', state.listener);
      win.clearTimeout(state.timer);
      state.listener = null;
      state.timer = null;
      element.hidden = true;
      if (element.dataset) delete element.dataset.transition;
    };
    state.listener = (event) => {
      if (event.target === element && event.propertyName === 'opacity') finish();
    };
    element.addEventListener('transitionend', state.listener);
    state.timer = win.setTimeout(finish, 260);
  }

  function renderPause() {
    options.hidden = Boolean(detail);
    details.hidden = !detail;
    if (detail) {
      const restart = detail === 'restart';
      details.innerHTML = '<h2>' + (restart ? 'Restart investigation?' : 'Return to main menu?') + '</h2><p>'
        + 'Your current investigation progress will be lost.</p><button type="button" data-action="confirm">Confirm</button>'
        + '<button type="button" data-action="back">Cancel</button>';
    }
    pause.focus({ preventScroll: true });
  }
  function resume() {
    screen = 'game';
    detail = null;
    hide(pause);
    doc.querySelector('#office-actions').inert = false;
    doc.querySelector('#office').inert = false;
    doc.querySelector('#office')?.focus();
  }
  function openPause() {
    if (screen !== 'game' || !canPause()) return;
    onPause?.();
    screen = 'pause';
    detail = null;
    show(pause);
    doc.querySelector('#office-actions').inert = true;
    doc.querySelector('#office').inert = true;
    renderPause();
  }
  function action(name) {
    if (name === 'resume') resume();
    else if (name === 'restart' || name === 'menu') {
      detail = name;
      renderPause();
    } else if (name === 'back') {
      detail = null;
      renderPause();
    } else if (name === 'confirm') {
      if (detail === 'restart' && onRestart()) resume();
      else if (detail === 'menu') onMenu();
    }
  }
  play.addEventListener('click', () => startGame?.());
  doc.querySelector('#about-game').addEventListener('click', () => { hide(main); onAbout?.(); });
  doc.querySelector('#pause-open').addEventListener('click', openPause);
  pause.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (button) action(button.dataset.action);
  });
  win.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || event.key !== 'Escape') return;
    if (screen === 'pause') { event.preventDefault(); resume(); }
    else if (screen === 'game' && canPauseFromKeyboard() && canPause()) { event.preventDefault(); openPause(); }
  });
  return {
    bindPlay(callback) { startGame = callback; },
    ready(value) { play.disabled = !value; },
    mainMenu() {
      screen = 'menu';
      detail = null;
      hide(pause);
      doc.querySelector('#office-actions').inert = false;
      doc.querySelector('#office').inert = false;
      show(main);
    },
    game() { screen = 'game'; hide(main); hide(pause); },
    get isPaused() { return screen === 'pause'; },
    get isMenu() { return screen === 'menu'; },
  };
}
