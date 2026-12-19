import { TRACKS } from '../props/catalog.js';

const evidence = [
  ['Ledger', '<path d="M12 9h27v36H14a4 4 0 0 1-4-4V13a4 4 0 0 1 2-4Z"/><path d="M16 9v32m-6 0h29m-18-22h12m-12 5h9"/>'],
  ['Audit Trail', '<path d="M13 7h22l7 7v31H13z"/><path d="M35 7v8h7M18 19h14m-14 6h10m-10 6h8"/><circle cx="34" cy="34" r="6"/><path d="m31 34 2 2 4-5"/>'],
  ['Statistical Report', '<path d="M12 7h23l7 7v31H12zM35 7v8h7"/><path d="M18 36h18m-16-3v-7h4v7m3 0V20h4v13m3 0V16h4v17"/>'],
  ['Membership Agreement', '<path d="M12 7h23l7 7v31H12zM35 7v8h7M18 19h15m-15 6h15"/><path d="M18 37c4-7 7-8 6-4s3 1 5-1 2 4 7 1"/>'],
  ['Preservation Sleeve', '<path d="M8 15h14l4 5h18v23H8z"/><path d="M14 15V8h22v12M13 26h25m-25 5h17"/>'],
];

function renderEvidence() {
  return evidence.map(([name, drawing]) => `<li class="journal-entry">
    <svg class="journal-icon" viewBox="0 0 52 52" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg>
    <span class="journal-entry-name">${name}</span><span class="journal-status">Unmarked</span>
  </li>`).join('');
}

function renderTracks() {
  return TRACKS.map((name, index) => `<li class="journal-entry">
    <span class="journal-number" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
    <span class="journal-entry-name">${name}</span><span class="journal-status">Unmarked</span>
  </li>`).join('');
}

function isTextInput(target) {
  return Boolean(target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
}

export function createJournal({ canOpen = () => true, document: doc = document, window: win = window } = {}) {
  const dialog = doc.querySelector('#journal-ui');
  const openButton = doc.querySelector('#journal-open');
  const closeButton = doc.querySelector('#journal-close');
  const tabs = [doc.querySelector('#evidence-tab'), doc.querySelector('#tracks-tab')];
  const panels = [doc.querySelector('#evidence-panel'), doc.querySelector('#tracks-panel')];
  doc.querySelector('#journal-evidence').innerHTML = renderEvidence();
  doc.querySelector('#journal-tracks').innerHTML = renderTracks();
  let activeTab = 0;
  let previousFocus;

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
    tabs[activeTab].focus();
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
  return { get isOpen() { return dialog.open; } };
}
