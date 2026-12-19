export function createMenus({ document: doc = document, window: win = window, canPause, onPause, onRestart, onMenu, onAbout }) {
  const main = doc.querySelector('#main-menu');
  const play = doc.querySelector('#play-game');
  const pause = doc.querySelector('#pause-menu');
  const options = doc.querySelector('#pause-options');
  const details = doc.querySelector('#pause-details');
  let screen = 'menu';
  let detail = null;
  let startGame;

  function renderPause() {
    options.hidden = Boolean(detail);
    details.hidden = !detail;
    if (detail === 'controls') {
      details.innerHTML = '<h2>Controls</h2><p>Drag to look. <span class="keyboard-controls">Click or press <kbd>E</kbd> to inspect.</span></p>'
        + '<p class="keyboard-controls"><kbd>J</kbd> opens the journal. <kbd>Esc</kbd> closes the current view or opens the pause menu.</p>'
        + '<p class="touch-controls">Tap the notebook to open the journal or the menu button to pause.</p>'
        + '<button type="button" data-action="back">Back</button>';
    } else if (detail) {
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
    pause.hidden = true;
    doc.querySelector('#office-actions').inert = false;
    doc.querySelector('#office').inert = false;
    doc.querySelector('#office')?.focus();
  }
  function openPause() {
    if (screen !== 'game' || !canPause()) return;
    onPause?.();
    screen = 'pause';
    detail = null;
    pause.hidden = false;
    doc.querySelector('#office-actions').inert = true;
    doc.querySelector('#office').inert = true;
    renderPause();
  }
  function action(name) {
    if (name === 'resume') resume();
    else if (name === 'controls' || name === 'restart' || name === 'menu') {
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
  doc.querySelector('#about-game').addEventListener('click', () => { main.hidden = true; onAbout?.(); });
  doc.querySelector('#pause-open').addEventListener('click', openPause);
  pause.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (button) action(button.dataset.action);
  });
  win.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || event.key !== 'Escape') return;
    if (screen === 'pause') { event.preventDefault(); resume(); }
    else if (screen === 'game' && canPause()) { event.preventDefault(); openPause(); }
  });
  return {
    bindPlay(callback) { startGame = callback; },
    ready(value) { play.disabled = !value; },
    mainMenu() {
      screen = 'menu';
      detail = null;
      pause.hidden = true;
      doc.querySelector('#office-actions').inert = false;
      doc.querySelector('#office').inert = false;
      main.hidden = false;
    },
    game() { screen = 'game'; main.hidden = true; pause.hidden = true; },
    get isPaused() { return screen === 'pause'; },
    get isMenu() { return screen === 'menu'; },
  };
}
