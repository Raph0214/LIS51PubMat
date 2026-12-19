import { createEvidenceStatuses, EVIDENCE_NAMES, EVIDENCE_STATUSES } from './evidence.js';
import { readClueMatrix, deduceTracks } from './deduction.js';
import { TRACKS } from '../props/catalog.js';

const marks = { unmarked: '', confirmed: '✓', eliminated: '×' };

function isTextInput(target) {
  return Boolean(target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
}

export function createJournal({
  design, session, onNewInvestigation, onCompleted, canOpen = () => true, document: doc = document, window: win = window,
} = {}) {
  const dialog = doc.querySelector('#journal-ui');
  const evidenceList = doc.querySelector('#journal-evidence');
  const tracksList = doc.querySelector('#journal-tracks');
  const summary = doc.querySelector('#track-summary');
  const feedback = doc.querySelector('#submission-feedback');
  const resultPanel = doc.querySelector('#journal-result');
  const title = doc.querySelector('#result-title');
  const statuses = createEvidenceStatuses();
  const matrix = readClueMatrix(design);
  let previousFocus;

  function updateEvidence() {
    evidenceList.innerHTML = EVIDENCE_NAMES.map((name, index) => {
      const current = statuses.get(name);
      const actions = EVIDENCE_STATUSES.map(({ value, label }) =>
        '<button type="button" data-status="' + value + '" aria-label="' + label + ': ' + name
        + '" title="' + label + '" aria-pressed="' + (current === value) + '">'
        + (marks[value] || 'Clear') + '</button>').join('');
      return '<li class="evidence-entry" data-evidence="' + index + '"><span class="entry-name">' + name
        + '</span><span class="evidence-mark" aria-live="polite">'
        + EVIDENCE_STATUSES.find((entry) => entry.value === current).label
        + '</span><div class="evidence-actions" role="group" aria-label="Status for ' + name + '">' + actions + '</div></li>';
    }).join('');
  }

  function updateTracks() {
    const tracks = deduceTracks(matrix, statuses);
    const possible = tracks.filter((track) => track.status === 'possible').length;
    if (session.selected && !tracks.some((track) => track.name === session.selected && track.status === 'possible')) {
      session.clearSelection();
    }
    tracksList.innerHTML = tracks.map(({ name, status }, index) =>
      '<li class="track-entry" data-track-status="' + status + '"><button type="button" class="track-choice" data-track-index="'
      + index + '" aria-pressed="' + (session.selected === name) + '"' + (status === 'eliminated' ? ' disabled' : '')
      + '><span class="entry-name">' + name + '</span><span class="track-state">'
      + (status === 'eliminated' ? 'Eliminated' : session.selected === name ? 'Selected' : 'Possible')
      + '</span></button></li>').join('');
    summary.textContent = possible ? possible + ' of ' + tracks.length + ' tracks possible.' : 'No tracks match your evidence decisions.';
    doc.querySelector('#submit-answer').disabled = possible === 0 || session.completed;
  }

  function updateCompletion() {
    resultPanel.hidden = !session.completed;
    doc.querySelector('.journal-pages').hidden = session.completed;
    if (session.completed) {
      title.textContent = 'Answer incorrect';
      doc.querySelector('#result-message').textContent = 'The investigation has ended.';
    }
  }

  function open() {
    if (dialog.open || !canOpen()) return;
    previousFocus = doc.activeElement;
    dialog.show();
    doc.querySelector('#journal-close').focus();
  }
  function close() { if (dialog.open) dialog.close(); }

  evidenceList.addEventListener('click', (event) => {
    if (session.completed) return;
    const button = event.target.closest('button[data-status]');
    if (!button || !evidenceList.contains(button)) return;
    const row = button.closest('[data-evidence]');
    const name = EVIDENCE_NAMES[Number(row.dataset.evidence)];
    statuses.set(name, button.dataset.status);
    row.querySelector('.evidence-mark').textContent = EVIDENCE_STATUSES.find((entry) => entry.value === button.dataset.status).label;
    for (const action of row.querySelectorAll('button[data-status]')) {
      action.setAttribute('aria-pressed', String(action === button));
    }
    feedback.textContent = '';
    updateTracks();
  });
  tracksList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-track-index]');
    if (!button || !tracksList.contains(button) || button.disabled) return;
    const track = TRACKS[Number(button.dataset.trackIndex)];
    if (deduceTracks(matrix, statuses).find((entry) => entry.name === track)?.status !== 'possible') return;
    if (!session.select(track)) return;
    feedback.textContent = '';
    updateTracks();
    tracksList.querySelector('[data-track-index="' + TRACKS.indexOf(track) + '"]')?.focus();
  });
  doc.querySelector('#submit-answer').addEventListener('click', () => {
    if (!deduceTracks(matrix, statuses).some((track) => track.status === 'possible')) return;
    if (session.selected && !deduceTracks(matrix, statuses).some((track) => track.name === session.selected && track.status === 'possible')) return;
    const outcome = session.submit();
    feedback.textContent = outcome.error ?? '';
    if (!outcome.result) return;
    updateCompletion();
    if (outcome.result === 'success') { close(); onCompleted?.(); }
    else title.focus();
  });
  doc.querySelector('#result-new-investigation').addEventListener('click', () => {
    if (onNewInvestigation?.()) close();
  });
  doc.querySelector('#journal-open').addEventListener('click', open);
  doc.querySelector('#journal-close').addEventListener('click', close);
  dialog.addEventListener('close', () => previousFocus?.focus());
  win.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (dialog.open && event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key.toLowerCase() === 'j' && !isTextInput(event.target)) {
      event.preventDefault();
      if (dialog.open) close(); else open();
    }
  });
  updateEvidence();
  updateTracks();
  updateCompletion();
  return {
    get isOpen() { return dialog.open; },
    open, close,
    resetEvidence() {
      statuses.reset();
      feedback.textContent = '';
      updateEvidence();
      updateTracks();
      updateCompletion();
    },
  };
}
