import { createNarrativeSequence } from './sequence.js';

export function createNarrative({ document: doc = document, canBegin, onBegin, onPlay, onMenu, onRetry }) {
  const sequence = createNarrativeSequence();
  const dialog = doc.querySelector('#narrative-ui');
  const content = doc.querySelector('.narrative-content');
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
  let previousMessage = null;
  let lastPhase = null;
  let viewChange = 0;
  let viewChangeListener = null;
  let textKey = null;
  let renderedTextKey = null;
  let currentSpans = [];
  let revealTimer = null;
  let textAnimating = false;
  let loadFailed = false;

  function resetTextAnimation() {
    if (revealTimer !== null) (doc.defaultView ?? globalThis).clearTimeout?.(revealTimer);
    revealTimer = null;
    textAnimating = false;
    textKey = null;
    renderedTextKey = null;
    currentSpans = [];
    previousMessage = null;
    viewChange++;
    if (viewChangeListener) {
      content.removeEventListener('transitionend', viewChangeListener);
      content.removeEventListener('transitioncancel', viewChangeListener);
      viewChangeListener = null;
    }
    dialog.classList?.remove('is-changing');
  }

  function letterSpans(text) {
    return Array.from(text, (character) => {
      const span = doc.createElement('span');
      span.className = 'dialogue-letter';
      span.textContent = character;
      return span;
    });
  }

  function revealLetters() {
    if (!textAnimating) return false;
    textAnimating = false;
    if (revealTimer !== null) (doc.defaultView ?? globalThis).clearTimeout?.(revealTimer);
    revealTimer = null;
    currentSpans.forEach((span) => {
      span.classList.add('is-visible');
      span.style.transitionDelay = '0ms';
      span.style.transitionDuration = '0ms';
    });
    return true;
  }

  function animateText(key, elements) {
    if (key === textKey) return;
    if (revealTimer !== null) (doc.defaultView ?? globalThis).clearTimeout?.(revealTimer);
    revealTimer = null;
    textKey = key;
    const spans = elements.flatMap((element) => [...(element.querySelectorAll?.('.dialogue-letter') ?? [])]);
    currentSpans = spans;
    if (reducedMotion || spans.length === 0) {
      spans.forEach((span) => span.classList.add('is-visible'));
      textAnimating = false;
      return;
    }
    const win = doc.defaultView ?? globalThis;
    const letterStep = spans.length > 1 ? Math.min(3, 420 / (spans.length - 1)) : 0;
    spans.forEach((span, index) => {
      span.style.setProperty('--letter-delay', `${index * letterStep}ms`);
      span.classList.remove('is-visible');
    });
    win.requestAnimationFrame?.(() => {
      if (textKey === key) spans.forEach((span) => span.classList.add('is-visible'));
    });
    textAnimating = true;
    revealTimer = win.setTimeout?.(() => {
      textAnimating = false;
      revealTimer = null;
    }, Math.min(Math.max(spans.length - 1, 0) * letterStep, 420) + 150) ?? null;
  }

  function setMessage(text) {
    if (text === previousMessage) return;
    previousMessage = text;
    fullMessage = text;
    message.replaceChildren(...letterSpans(fullMessage));
  }

  function render() {
    const view = sequence.view;
    if (!view) return;
    dialog.dataset.view = sequence.phase;
    const phaseChanged = lastPhase !== null && lastPhase !== sequence.phase;
    if (phaseChanged && view.about && dialog.open && dialog.classList) {
      const change = ++viewChange;
      if (viewChangeListener) {
        content.removeEventListener('transitionend', viewChangeListener);
        content.removeEventListener('transitioncancel', viewChangeListener);
        viewChangeListener = null;
      }
      dialog.classList.add('is-changing');
      if (reducedMotion || !content?.addEventListener) dialog.classList.remove('is-changing');
      else {
        viewChangeListener = (event) => {
          if (event.target !== content || event.propertyName !== 'opacity' || change !== viewChange) return;
          content.removeEventListener('transitionend', viewChangeListener);
          content.removeEventListener('transitioncancel', viewChangeListener);
          viewChangeListener = null;
          dialog.classList.remove('is-changing');
        };
        content.addEventListener('transitionend', viewChangeListener);
        content.addEventListener('transitioncancel', viewChangeListener);
      }
    }
    lastPhase = sequence.phase;
    message.hidden = !view.message;
    tracks.hidden = !view.tracks;
    about.hidden = !view.about;
    skip.hidden = !['introduction', 'tracks', 'instructions', 'conclusion'].includes(sequence.phase);
    retry.hidden = !view.retry;
    const key = `${sequence.phase}:${view.message ?? view.tracks?.join('|') ?? ''}`;
    if (key !== renderedTextKey) {
      setMessage(view.message ?? '');
      if (view.tracks) {
        trackList.replaceChildren(...view.tracks.map((track) => {
          const item = doc.createElement('li');
          item.replaceChildren(...letterSpans(track));
          return item;
        }));
      }
      renderedTextKey = key;
      const elements = [message];
      if (view.tracks) elements.push(trackList);
      animateText(key, elements);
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
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  const windowTarget = doc.defaultView ?? globalThis.window;
  windowTarget?.addEventListener?.('keydown', (event) => {
    if (!dialog.open || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation?.();
    event.stopPropagation();
  }, true);
  function begin() {
    if (!canBegin() || onBegin?.() === false) return false;
    sequence.skip();
    dialog.close();
    return true;
  }

  next.addEventListener('click', () => {
    if (revealLetters()) return;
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
      resetTextAnimation();
      sequence.play();
      const ready = onPlay?.();
      if (ready && typeof ready.then === 'function') ready.then(show);
      else show();
    },
    about() { resetTextAnimation(); sequence.about(); show(); },
    mainMenu() {
      resetTextAnimation();
      if (dialog.open) dialog.close();
      sequence.mainMenu();
      onMenu?.();
    },
    conclude() {
      resetTextAnimation();
      if (sequence.conclude()) show();
    },
    fail() { resetTextAnimation(); if (sequence.fail()) show(); },
    resumeInvestigation() { sequence.resume(); },
    refresh: render,
    failLoading() { loadFailed = true; render(); },
    get investigationActive() { return sequence.investigationActive; },
    get journalAvailable() { return sequence.journalAvailable; },
    get phase() { return sequence.phase; },
  };
}
