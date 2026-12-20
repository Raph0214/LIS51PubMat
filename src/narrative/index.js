import { createNarrativeSequence } from './sequence.js';

export function createNarrative({ document: doc = document, canBegin, onBegin, onPlay, onMenu, onRetry }) {
  const sequence = createNarrativeSequence();
  const dialog = doc.querySelector('#narrative-ui');
  const message = doc.querySelector('#narrative-message');
  const tracks = doc.querySelector('#narrative-tracks');
  const trackList = doc.querySelector('#narrative-track-list');
  const next = doc.querySelector('#narrative-next');
  const loading = doc.querySelector('#narrative-loading');
  const about = doc.querySelector('#narrative-about');
  const skip = doc.querySelector('#narrative-skip');
  const retry = doc.querySelector('#narrative-retry');
  const reducedMotion = doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ?? globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let fullMessage = '';
  let typedCharacters = 0;
  let typingElapsed = 0;
  let lastPhase = null;
  let viewChange = 0;
  let loadFailed = false;

  function setMessage(text) {
    if (text === fullMessage) return;
    fullMessage = text;
    typedCharacters = reducedMotion ? fullMessage.length : 0;
    typingElapsed = 0;
    message.textContent = fullMessage.slice(0, typedCharacters);
  }

  function revealMessage() {
    typedCharacters = fullMessage.length;
    typingElapsed = 0;
    message.textContent = fullMessage;
  }

  function render() {
    const view = sequence.view;
    if (!view) return;
    dialog.dataset.view = sequence.phase;
    setMessage(view.message ?? '');
    if (lastPhase !== null && lastPhase !== sequence.phase && dialog.open && dialog.classList) {
      const change = ++viewChange;
      dialog.classList.add('is-changing');
      const win = doc.defaultView ?? globalThis.window;
      win?.requestAnimationFrame?.(() => win.requestAnimationFrame(() => {
        if (change === viewChange) dialog.classList.remove('is-changing');
      }));
    }
    lastPhase = sequence.phase;
    message.hidden = !view.message;
    tracks.hidden = !view.tracks;
    about.hidden = !view.about;
    skip.hidden = !['introduction', 'tracks', 'instructions', 'conclusion'].includes(sequence.phase);
    retry.hidden = !view.retry;
    if (view.tracks) {
      trackList.replaceChildren(...view.tracks.map((track) => {
        const item = doc.createElement('li');
        item.textContent = track;
        return item;
      }));
    }
    next.textContent = view.button;
    const waiting = view.button === 'Begin Investigation' && !canBegin();
    next.disabled = waiting;
    loading.hidden = !waiting;
    loading.textContent = loadFailed ? 'The office could not be loaded. Reload to try again.' : 'Preparing the office…';
  }

  function show() {
    render();
    if (!dialog.open) {
      dialog.showModal();
      dialog.focus({ preventScroll: true });
    }
  }

  dialog.addEventListener('cancel', (event) => event.preventDefault());
  function begin() {
    if (!canBegin() || onBegin?.() === false) return false;
    sequence.skip();
    dialog.close();
    return true;
  }

  next.addEventListener('click', () => {
    if (typedCharacters < fullMessage.length) {
      revealMessage();
      return;
    }
    if (sequence.phase === 'about' || sequence.phase === 'failure') {
      dialog.close();
      sequence.mainMenu();
      onMenu?.();
      return;
    }
    if (sequence.view?.button === 'Begin Investigation') { begin(); return; }
    const phase = sequence.advance();
    if (phase === 'investigation') {
      dialog.close();
      onBegin?.();
    } else {
      render();
    }
  });
  skip.addEventListener('click', () => {
    if (['introduction', 'tracks', 'instructions'].includes(sequence.phase)) { begin(); return; }
    if (sequence.phase === 'conclusion') { sequence.skip(); render(); }
  });
  retry.addEventListener('click', () => {
    if (sequence.phase !== 'failure' || onRetry?.() === false) return;
    sequence.resume();
    dialog.close();
  });

  return {
    play() {
      sequence.play();
      const ready = onPlay?.();
      if (ready && typeof ready.then === 'function') ready.then(show);
      else show();
    },
    about() { sequence.about(); show(); },
    mainMenu() {
      if (dialog.open) dialog.close();
      sequence.mainMenu();
      onMenu?.();
    },
    conclude() {
      if (sequence.conclude()) show();
    },
    fail() { if (sequence.fail()) show(); },
    resumeInvestigation() { sequence.resume(); },
    refresh: render,
    failLoading() { loadFailed = true; render(); },
    update(delta) {
      if (typedCharacters >= fullMessage.length || !fullMessage) return;
      typingElapsed += delta;
      const visibleCharacters = Math.min(fullMessage.length, Math.floor(typingElapsed * 46));
      if (visibleCharacters !== typedCharacters) {
        typedCharacters = visibleCharacters;
        message.textContent = fullMessage.slice(0, typedCharacters);
      }
    },
    get investigationActive() { return sequence.investigationActive; },
    get journalAvailable() { return sequence.journalAvailable; },
    get phase() { return sequence.phase; },
  };
}
