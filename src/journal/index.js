import { createEvidenceStatuses, EVIDENCE_NAMES, EVIDENCE_STATUSES } from './evidence.js';
import { readClueMatrix, deduceTracks } from './deduction.js';
import { TRACKS } from '../props/catalog.js';

const drawings = [
  '<path d="M12 9h27v36H14a4 4 0 0 1-4-4V13a4 4 0 0 1 2-4Z"/><path d="M16 9v32m-6 0h29m-18-22h12m-12 5h9"/>',
  '<path d="M13 7h22l7 7v31H13z"/><path d="M35 7v8h7M18 19h14m-14 6h10m-10 6h8"/><circle cx="34" cy="34" r="6"/><path d="m31 34 2 2 4-5"/>',
  '<path d="M12 7h23l7 7v31H12zM35 7v8h7"/><path d="M18 36h18m-16-3v-7h4v7m3 0V20h4v13m3 0V16h4v17"/>',
  '<path d="M12 7h23l7 7v31H12zM35 7v8h7M18 19h15m-15 6h15"/><path d="M18 37c4-7 7-8 6-4s3 1 5-1 2 4 7 1"/>',
  '<path d="M8 15h14l4 5h18v23H8z"/><path d="M14 15V8h22v12M13 26h25m-25 5h17"/>',
];

function renderEvidence(statuses) {
  return EVIDENCE_NAMES.map((name, index) => {
    const current = statuses.get(name);
    const label = EVIDENCE_STATUSES.find((entry) => entry.value === current).label;
    const actions = EVIDENCE_STATUSES.map(({ value, label: action }) =>
      `<button type="button" data-status="${value}" aria-pressed="${value === current}">${action}</button>`).join('');
    return `<li class="journal-entry evidence-entry" data-evidence="${index}">
    <svg class="journal-icon" viewBox="0 0 52 52" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${drawings[index]}</svg>
    <span class="journal-entry-name">${name}</span><span class="journal-status" aria-live="polite">${label}</span>
    <div class="evidence-actions" role="group" aria-label="Status for ${name}">${actions}</div>
  </li>`;
  }).join('');
}

function renderTracks(tracks, selected) {
  return tracks.map(({ name, status }, index) => `<li class="journal-entry track-entry" data-track-status="${status}">
    <button class="track-choice" type="button" data-track-index="${index}" aria-pressed="${name === selected}">
      <span class="journal-number" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
      <span class="journal-entry-name">${name}</span><span class="journal-status">${status === 'possible' ? 'Possible' : 'Eliminated'}</span>
      <span class="choice-label" aria-hidden="true">${name === selected ? 'Selected' : 'Select'}</span>
    </button>
  </li>`).join('');
}

function isTextInput(target) {
  return Boolean(target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
}

export function createJournal({
  design, session, onNewInvestigation, onCompleted, canOpen = () => true, document: doc = document, window: win = window,
} = {}) {
  const dialog = doc.querySelector('#journal-ui');
  const openButton = doc.querySelector('#journal-open');
  const closeButton = doc.querySelector('#journal-close');
  const tabs = [doc.querySelector('#evidence-tab'), doc.querySelector('#tracks-tab')];
  const panels = [doc.querySelector('#evidence-panel'), doc.querySelector('#tracks-panel')];
  const statuses = createEvidenceStatuses();
  const matrix = readClueMatrix(design);
  const evidenceList = doc.querySelector('#journal-evidence');
  const tracksList = doc.querySelector('#journal-tracks');
  const trackSummary = doc.querySelector('#track-summary');
  const submitControls = doc.querySelector('#journal-submit-controls');
  const submitButton = doc.querySelector('#submit-answer');
  const feedback = doc.querySelector('#submission-feedback');
  const resultPanel = doc.querySelector('#journal-result');
  const resultTitle = doc.querySelector('#result-title');
  const resultMessage = doc.querySelector('#result-message');
  const tabList = doc.querySelector('.journal-tabs');
  evidenceList.innerHTML = renderEvidence(statuses);
  function updateTracks() {
    const tracks = deduceTracks(matrix, statuses);
    const possible = tracks.filter((track) => track.status === 'possible').length;
    tracksList.innerHTML = renderTracks(tracks, session.selected);
    trackSummary.textContent = possible === 0
      ? 'No tracks match your evidence decisions.'
      : `${possible} of ${tracks.length} tracks possible.`;
  }
  function updateCompletion() {
    const completed = session.completed;
    tabList.hidden = submitControls.hidden = completed;
    resultPanel.hidden = !completed;
    if (completed) {
      for (const panel of panels) panel.hidden = true;
      resultTitle.textContent = session.result === 'success' ? 'Answer correct' : 'Answer incorrect';
      resultMessage.textContent = session.result === 'success'
        ? 'Investigation solved. LIS is more than the traditional idea of librarianship.'
        : 'The investigation has ended.';
    } else {
      panels.forEach((panel, index) => { panel.hidden = index !== activeTab; });
    }
  }
  updateTracks();
  let activeTab = 0;
  let previousFocus;

  evidenceList.addEventListener('click', (event) => {
    if (session.completed) return;
    const button = event.target.closest('button[data-status]');
    if (!button || !evidenceList.contains(button)) return;
    const row = button.closest('[data-evidence]');
    const name = EVIDENCE_NAMES[Number(row.dataset.evidence)];
    const status = button.dataset.status;
    statuses.set(name, status);
    row.querySelector('.journal-status').textContent = EVIDENCE_STATUSES.find((entry) => entry.value === status).label;
    for (const action of row.querySelectorAll('button[data-status]')) {
      action.setAttribute('aria-pressed', String(action.dataset.status === status));
    }
    updateTracks();
  });

  tracksList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-track-index]');
    if (!button || !tracksList.contains(button)) return;
    const track = TRACKS[Number(button.dataset.trackIndex)];
    if (!session.select(track)) return;
    feedback.textContent = '';
    for (const choice of tracksList.querySelectorAll('button[data-track-index]')) {
      const selected = TRACKS[Number(choice.dataset.trackIndex)] === session.selected;
      choice.setAttribute('aria-pressed', String(selected));
      choice.querySelector('.choice-label').textContent = selected ? 'Selected' : 'Select';
    }
  });
  submitButton.addEventListener('click', () => {
    const outcome = session.submit();
    feedback.textContent = outcome.error ?? '';
    if (!outcome.result) return;
    updateCompletion();
    resultTitle.focus();
    if (outcome.result === 'success') {
      close();
      onCompleted?.();
    }
  });
  doc.querySelector('#result-new-investigation').addEventListener('click', () => {
    if (onNewInvestigation?.()) close();
  });

  function selectTab(index, focus = false) {
    activeTab = index;
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
    if (focus) tabs[index].focus();
  }

  function open() {
    if (dialog.open || !canOpen()) return;
    previousFocus = doc.activeElement;
    dialog.showModal();
    if (session.completed) resultTitle.focus();
    else tabs[activeTab].focus();
  }

  function close() {
    if (dialog.open) dialog.close();
  }

  openButton.addEventListener('click', open);
  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', () => previousFocus?.focus());
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(index));
    tab.addEventListener('keydown', (event) => {
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
          : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
      if (next === null) return;
      event.preventDefault();
      selectTab(next, true);
    });
  });
  win.addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (dialog.open && event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key.toLowerCase() === 'j' && !isTextInput(event.target)) {
      event.preventDefault();
      if (dialog.open) close();
      else open();
    }
  });
  return {
    get isOpen() { return dialog.open; },
    open,
    resetEvidence() {
      statuses.reset();
      activeTab = 0;
      selectTab(0);
      feedback.textContent = '';
      evidenceList.innerHTML = renderEvidence(statuses);
      updateTracks();
      updateCompletion();
    },
  };
}
