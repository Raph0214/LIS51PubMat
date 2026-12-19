import { createCameraLook } from './cameraLook.js';
import { createTargeting } from './targeting.js';
import { createInspection } from './inspection.js';
import { Vector2 } from 'three';

export function createInteraction({
  root, props, camera, canvas, scene, effects, inspectionFactory = createInspection, isJournalOpen = () => false,
  isInteractionBlocked = () => false, onInspect = () => {},
}) {
  const look = createCameraLook(camera);
  const targeting = createTargeting(root, props);
  const overlay = document.querySelector('#inspection-ui');
  const inspectionCanvas = document.querySelector('#inspection-canvas');
  const title = document.querySelector('#inspection-title');
  const cursor = document.querySelector('#scene-cursor');
  const journalButton = document.querySelector('#journal-open');
  const message = document.querySelector('#inspection-message');
  let target = null;
  let inspection = null;
  let gesture = null;
  let targetElapsed = 0;
  let pointer = null;
  let stillTime = 0;
  let mousePointer = false;

  function updatePointer(event) {
    mousePointer = event.pointerType === 'mouse' && (globalThis.matchMedia?.('(pointer: fine)').matches ?? true);
    stillTime = 0;
    if (cursor) {
      cursor.style.left = event.clientX + 'px';
      cursor.style.top = event.clientY + 'px';
      cursor.hidden = !mousePointer;
      cursor.classList.remove('show-prompt');
      cursor.classList.toggle('prompt-left', event.clientX > window.innerWidth - 270);
      cursor.classList.toggle('prompt-above', event.clientY > window.innerHeight - 40);
    }
    const bounds = canvas.getBoundingClientRect();
    pointer = new Vector2(
      (event.clientX - bounds.left) / bounds.width * 2 - 1,
      1 - (event.clientY - bounds.top) / bounds.height * 2,
    );
  }

  function select(next) {
    if (next?.object === target?.object) return;
    target = next;
    effects.highlight(target?.object ?? null);
  }

  function open() {
    if (!target || inspection) return;
    const selected = target;
    onInspect();
    select(null);
    look.setEnabled(false);
    inspection = inspectionFactory(selected.object, inspectionCanvas, scene, camera.aspect);
    title.textContent = selected.label;
    message.textContent = selected.object.userData.inspectionMessage ?? '';
    message.hidden = !message.textContent;
    overlay.hidden = false;
    cursor.hidden = true;
    if (journalButton) journalButton.hidden = true;
    document.querySelector('#close-inspection').focus();
  }

  function close() {
    if (!inspection) return;
    inspection.dispose();
    inspection = null;
    overlay.hidden = true;
    if (journalButton) journalButton.hidden = false;
    look.setEnabled(true);
    canvas.focus();
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (isInteractionBlocked() || inspection || gesture || event.isPrimary === false
      || (event.pointerType === 'mouse' && event.button !== 0)) return;
    updatePointer(event);
    gesture = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      lastX: event.clientX, lastY: event.clientY, dragging: false,
    };
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (isInteractionBlocked()) return;
    if (gesture && event.pointerId !== gesture.id) return;
    if (!gesture && event.pointerType === 'touch') return;
    updatePointer(event);
    if (!gesture) return;
    const threshold = event.pointerType === 'touch' ? 10 : 5;
    if (!gesture.dragging && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < threshold) return;
    gesture.dragging = true;
    const bounds = canvas.getBoundingClientRect();
    look.rotate(event.clientX - gesture.lastX, event.clientY - gesture.lastY, bounds.width, bounds.height);
    gesture.lastX = event.clientX;
    gesture.lastY = event.clientY;
    canvas.classList.add('dragging');
  });
  function endGesture(event, cancelled = false) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const tap = !cancelled && !gesture.dragging
      && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < (event.pointerType === 'touch' ? 10 : 5);
    gesture = null;
    canvas.classList.remove('dragging');
    if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    const bounds = canvas.getBoundingClientRect();
    const inside = event.clientX >= bounds.left && event.clientX <= bounds.left + bounds.width
      && event.clientY >= bounds.top && event.clientY <= bounds.top + bounds.height;
    if (tap && inside && !inspection) {
      updatePointer(event);
      select(targeting.find(camera, pointer));
      open();
    }
    if (cancelled || event.pointerType === 'touch' || !inside) {
      pointer = null;
      select(null);
    }
  }
  canvas.addEventListener('pointerup', (event) => endGesture(event));
  canvas.addEventListener('pointercancel', (event) => endGesture(event, true));
  canvas.addEventListener('lostpointercapture', (event) => endGesture(event, true));
  canvas.addEventListener('pointerleave', () => {
    cursor.hidden = true;
    mousePointer = false;
    if (gesture) return;
    pointer = null;
    select(null);
  });
  document.querySelector('#close-inspection').addEventListener('click', close);
  window.addEventListener('keydown', (event) => {
    if (event.repeat || isJournalOpen() || isInteractionBlocked()) return;
    if (inspection && event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (!inspection && !gesture && event.key.toLowerCase() === 'e') {
      select(targeting.find(camera, pointer));
      open();
    }
  });
  return {
    canOpenJournal() { return !inspection && !gesture; },
    update(delta) {
      if (isInteractionBlocked()) {
        cursor.hidden = true;
        select(null);
        return;
      }
      if (inspection) {
        inspection.render();
        return;
      }
      stillTime += delta;
      cursor.classList.toggle('show-prompt', Boolean(mousePointer && target && stillTime > 0.45));
      cursor.classList.toggle('over-prop', Boolean(target));
      targetElapsed += delta;
      if (targetElapsed >= 1 / 30) {
        select(targeting.find(camera, pointer));
        targetElapsed = 0;
      }
    },
    get isInspecting() { return Boolean(inspection); },
    refreshTargets() { targeting.refresh(); },
    clearTarget() { select(null); },
    resize(aspect) {
      look.resize();
      inspection?.resize(aspect);
    },
  };
}
