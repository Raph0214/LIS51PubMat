import { createNarrativeSequence } from './sequence.js';

export function createNarrative({ document: doc = document, canBegin, onBegin, onPlay, onMenu }) {
  const sequence = createNarrativeSequence();
  const dialog = doc.querySelector('#narrative-ui');
  const message = doc.querySelector('#narrative-message');
  const tracks = doc.querySelector('#narrative-tracks');
  const trackList = doc.querySelector('#narrative-track-list');
  const next = doc.querySelector('#narrative-next');
  const loading = doc.querySelector('#narrative-loading');
  const credits = doc.querySelector('#narrative-credits');
  let loadFailed = false;

  function render() {
    const view = sequence.view;
    if (!view) return;
    message.textContent = view.message ?? '';
    message.hidden = !view.message;
    tracks.hidden = !view.tracks;
    credits.hidden = !view.credits;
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
    if (!dialog.open) dialog.showModal();
    next.focus();
  }

  dialog.addEventListener('cancel', (event) => event.preventDefault());
  next.addEventListener('click', () => {
    if (sequence.phase === 'credits') {
      dialog.close();
      sequence.mainMenu();
      onMenu?.();
      return;
    }
    if (sequence.view?.button === 'Begin Investigation' && !canBegin()) return;
    const phase = sequence.advance();
    if (phase === 'investigation') {
      dialog.close();
      onBegin?.();
    } else {
      render();
    }
  });

  return {
    play() { sequence.play(); onPlay?.(); show(); },
    mainMenu() {
      if (dialog.open) dialog.close();
      sequence.mainMenu();
      onMenu?.();
    },
    conclude() {
      if (sequence.conclude()) show();
    },
    resumeInvestigation() { sequence.resume(); },
    refresh: render,
    failLoading() { loadFailed = true; render(); },
    get investigationActive() { return sequence.investigationActive; },
    get journalAvailable() { return sequence.journalAvailable; },
    get phase() { return sequence.phase; },
  };
}
