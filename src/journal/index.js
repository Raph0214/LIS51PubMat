import { createEvidenceStatuses, EVIDENCE_NAMES, EVIDENCE_STATUSES } from './evidence.js';
import { readClueMatrix, deduceTracks } from './deduction.js';
import { TRACKS } from '../props/catalog.js';

const marks = { unmarked: '', confirmed: '✓', eliminated: '×' };

function isTextInput(target) {
  return Boolean(target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
}

export function createJournal({
  design, session, onCompleted, onStateChange, onOpen, onClose,
  canOpen = () => true, document: doc = document, window: win = window,
} = {}) {
  const dialog = doc.querySelector('#journal-ui');
  const evidenceList = doc.querySelector('#journal-evidence');
  const tracksList = doc.querySelector('#journal-tracks');
  const summary = doc.querySelector('#track-summary');
  const feedback = doc.querySelector('#submission-feedback');
  const statuses = createEvidenceStatuses();
  const matrix = readClueMatrix(design);
  let previousFocus;

  function evidenceSnapshot() {
    return Object.fromEntries(EVIDENCE_NAMES.map((name) => [name, statuses.get(name)]));
  }

  function updateEvidence() {
    evidenceList.innerHTML = EVIDENCE_NAMES.map((name, index) => {
      const current = statuses.get(name);
      const actions = EVIDENCE_STATUSES.filter(({ value }) => value !== 'unmarked').map(({ value, label }) =>
        '<button type="button" data-status="' + value + '" aria-label="' + label + ': ' + name
        + '" title="' + label + '" aria-pressed="' + (current === value) + '">'
        + marks[value] + '</button>').join('');
      return '<li class="evidence-entry" data-mark="' + current + '" data-evidence="' + index + '"><span class="entry-name">' + name
        + '</span><span class="evidence-mark" aria-live="polite">'
        + EVIDENCE_STATUSES.find((entry) => entry.value === current).label
        + '</span><div class="evidence-actions" role="group" aria-label="Status for ' + name + '">' + actions + '</div></li>';
    }).join('');
  }

  function updateTracks() {
    const tracks = deduceTracks(matrix, statuses);
    const hasConfirmed = EVIDENCE_NAMES.some((name) => statuses.get(name) === 'confirmed');
    const possible = tracks.filter((track) => track.status === 'possible').length;
    if (session.selected && !tracks.some((track) => track.name === session.selected && track.status === 'possible')) {
      session.clearSelection();
    }
    tracksList.innerHTML = tracks.map(({ name, status }, index) =>
      '<li class="track-entry" data-track-status="' + status + '" data-supported="' + (hasConfirmed && status === 'possible')
      + '"><button type="button" class="track-choice" data-track-index="'
      + index + '" aria-pressed="' + (session.selected === name) + '"' + (status === 'eliminated' ? ' disabled' : '')
      + '><span class="entry-name">' + name + '</span><span class="track-state">'
      + (status === 'eliminated' ? 'Eliminated' : session.selected === name ? 'Selected' : 'Possible')
      + '</span></button></li>').join('');
    summary.textContent = possible ? possible + ' of ' + tracks.length + ' tracks possible.' : 'No tracks match your evidence decisions.';
    doc.querySelector('#submit-answer').disabled = possible === 0 || session.completed;
    return Object.fromEntries(tracks.map(({ name, status }) => [
      name,
      session.selected === name ? 'selected' : status,
    ]));
  }

  function open() {
    if (dialog.open || !canOpen()) return;
    onOpen?.();
    previousFocus = doc.activeElement;
    dialog.show();
    doc.querySelector('#journal-open').setAttribute('aria-expanded', 'true');
    dialog.focus({ preventScroll: true });
  }
  function close() {
    if (!dialog.open) return;
    dialog.close();
    doc.querySelector('#journal-open').setAttribute('aria-expanded', 'false');
    onClose?.();
  }

  evidenceList.addEventListener('click', (event) => {
    if (session.completed) return;
    const button = event.target.closest('button[data-status]');
    if (!button || !evidenceList.contains(button)) return;
    const row = button.closest('[data-evidence]');
    const name = EVIDENCE_NAMES[Number(row.dataset.evidence)];
    const previousEvidenceStatuses = evidenceSnapshot();
    const previousTrackStatuses = updateTracks();
    const status = statuses.get(name) === button.dataset.status ? 'unmarked' : button.dataset.status;
    statuses.set(name, status);
    row.dataset.mark = status;
    row.querySelector('.evidence-mark').textContent = EVIDENCE_STATUSES.find((entry) => entry.value === status).label;
    for (const action of row.querySelectorAll('button[data-status]')) {
      action.setAttribute('aria-pressed', String(action.dataset.status === status));
    }
    feedback.textContent = '';
    const trackStatuses = updateTracks();
    const changedTracks = TRACKS.filter((track) => previousTrackStatuses[track] !== trackStatuses[track]);
    const evidenceStatuses = evidenceSnapshot();
    if (previousEvidenceStatuses[name] !== status || changedTracks.length) {
      onStateChange?.({
        evidenceStatuses, selectedTrack: session.selected, trackStatuses,
        directItem: { section: 'evidence', name }, changedTracks,
      });
    }
  });
  tracksList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-track-index]');
    if (!button || !tracksList.contains(button) || button.disabled) return;
    const track = TRACKS[Number(button.dataset.trackIndex)];
    if (deduceTracks(matrix, statuses).find((entry) => entry.name === track)?.status !== 'possible') return;
    const previousTrackStatuses = updateTracks();
    if (!session.select(track)) return;
    feedback.textContent = '';
    const trackStatuses = updateTracks();
    const changedTracks = TRACKS.filter((name) => previousTrackStatuses[name] !== trackStatuses[name]);
    if (changedTracks.length) {
      onStateChange?.({
        evidenceStatuses: evidenceSnapshot(), selectedTrack: session.selected, trackStatuses,
        directItem: { section: 'tracks', name: track }, changedTracks,
      });
    }
    if (event.detail === 0) tracksList.querySelector('[data-track-index="' + TRACKS.indexOf(track) + '"]')?.focus();
  });
  doc.querySelector('#submit-answer').addEventListener('click', () => {
    if (!deduceTracks(matrix, statuses).some((track) => track.status === 'possible')) return;
    if (session.selected && !deduceTracks(matrix, statuses).some((track) => track.name === session.selected && track.status === 'possible')) return;
    const outcome = session.submit();
    feedback.textContent = outcome.error ?? '';
    if (!outcome.result) return;
    close();
    onCompleted?.(outcome.result, evidenceSnapshot(), updateTracks());
  });
  doc.querySelector('#journal-open').addEventListener('click', () => dialog.open ? close() : open());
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
  return {
    get isOpen() { return dialog.open; },
    open, close,
    resetEvidence() {
      statuses.reset();
      feedback.textContent = '';
      updateEvidence();
      updateTracks();
    },
  };
}
