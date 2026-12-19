import { createNarrativeSequence } from './sequence.js';

export function createNarrative({ document: doc = document, canBegin, onBegin, onFinish }) {
  const sequence = createNarrativeSequence();
  const dialog = doc.querySelector('#narrative-ui');
  const message = doc.querySelector('#narrative-message');
  const tracks = doc.querySelector('#narrative-tracks');
  const trackList = doc.querySelector('#narrative-track-list');
  const next = doc.querySelector('#narrative-next');
  const loading = doc.querySelector('#narrative-loading');
  let loadFailed = false;

  function render() {
    const view = sequence.view;
    if (!view) return;
    message.textContent = view.message ?? '';
    message.hidden = !view.message;
    tracks.hidden = !view.tracks;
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
    if (sequence.view?.button === 'Begin Investigation' && !canBegin()) return;
    const phase = sequence.advance();
    if (phase === 'investigation' || phase === 'ended') {
      dialog.close();
      if (phase === 'investigation') onBegin?.();
      else onFinish?.();
    } else {
      render();
    }
  });

  return {
    start() { show(); },
    conclude() {
      if (sequence.conclude()) show();
    },
    resumeInvestigation() { sequence.resume(); },
    refresh: render,
    failLoading() { loadFailed = true; render(); },
    get investigationActive() { return sequence.investigationActive; },
    get journalAvailable() { return sequence.journalAvailable; },
  };
}
