import { createCameraLook } from './cameraLook.js';
import { createTargeting } from './targeting.js';
import { createInspection } from './inspection.js';
import { Vector2 } from 'three';

export function createInteraction({
  root, props, camera, canvas, scene, effects, inspectionFactory = createInspection, isJournalOpen = () => false,
  isInteractionBlocked = () => false, onInspect = () => {}, onChange = () => {},
}) {
  const look = createCameraLook(camera);
  const targeting = createTargeting(root, props);
  const overlay = document.querySelector('#inspection-ui');
  const inspectionCanvas = document.querySelector('#inspection-canvas');
  const title = document.querySelector('#inspection-title');
  const message = document.querySelector('#inspection-message');
  let target = null;
  let inspection = null;
  let inspectionClosing = false;
  let gesture = null;
  let targetElapsed = 0;
  let pointer = null;
  let targetDirty = true;

  function updatePointer(event) {
    targetDirty = true;
    const bounds = canvas.getBoundingClientRect();
    pointer = new Vector2(
      (event.clientX - bounds.left) / bounds.width * 2 - 1,
      1 - (event.clientY - bounds.top) / bounds.height * 2,
    );
    onChange();
  }

  function select(next) {
    if (next?.object === target?.object) return;
    target = next;
    effects.highlight(target?.object ?? null);
    canvas.classList.toggle('over-prop', Boolean(target));
    onChange();
  }

  function open() {
    if (!target || inspection || inspectionClosing) return;
    const selected = target;
    onInspect();
    select(null);
    look.setEnabled(false);
    inspection = inspectionFactory(selected.object, inspectionCanvas, scene, camera.aspect, onChange);
    inspectionClosing = false;
    delete overlay.dataset.closing;
    inspection.setActive?.(true);
    title.textContent = selected.label;
    message.textContent = selected.object.userData.inspectionMessage ?? '';
    message.hidden = !message.textContent;
    overlay.hidden = false;
    onChange();
  }

  function finishClose() {
    if (!inspection) return;
    inspection.dispose();
    inspection = null;
    inspectionClosing = false;
    delete overlay.dataset.closing;
    overlay.hidden = true;
    look.setEnabled(true);
    targetDirty = true;
    canvas.focus();
    onChange();
  }

  function close() {
    if (!inspection || inspectionClosing) return;
    if (typeof inspection.setActive !== 'function') {
      finishClose();
      return;
    }
    inspectionClosing = true;
    overlay.dataset.closing = 'true';
    inspection.setActive(false);
    onChange();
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
      targetDirty = true;
      select(null);
    }
  }
  canvas.addEventListener('pointerup', (event) => endGesture(event));
  canvas.addEventListener('pointercancel', (event) => endGesture(event, true));
  canvas.addEventListener('lostpointercapture', (event) => endGesture(event, true));
  canvas.addEventListener('pointerleave', () => {
    if (gesture) return;
    pointer = null;
    targetDirty = true;
    select(null);
  });
  document.querySelector('#close-inspection').addEventListener('click', close);
  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || isJournalOpen() || isInteractionBlocked()) return;
    if (inspection && event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (!inspection && !gesture && event.key.toLowerCase() === 'e') {
      select(targeting.find(camera, pointer));
      open();
    }
  });
  return {
    canOpenJournal() { return !gesture; },
    closeInspection: close,
    reset() {
      finishClose();
      const captured = gesture?.id;
      gesture = null;
      if (captured !== undefined && canvas.hasPointerCapture?.(captured)) canvas.releasePointerCapture(captured);
      pointer = null;
      targetDirty = true;
      targetElapsed = 0;
      canvas.classList.remove('dragging');
      select(null);
      look.reset();
      onChange();
    },
    update(delta) {
      const lookMoving = look.update(delta);
      if (inspection) {
        const finished = inspection.render(delta);
        if (inspectionClosing && finished !== false) finishClose();
        const highlightAnimating = effects.update?.(delta) ?? false;
        return Boolean(inspection?.needsFrame) || highlightAnimating;
      }
      if (isInteractionBlocked()) {
        if (target) select(null);
        targetDirty = false;
        targetElapsed = 0;
        const highlightAnimating = effects.update?.(delta) ?? false;
        return lookMoving || highlightAnimating;
      }
      targetElapsed += delta;
      if (targetDirty && targetElapsed >= 1 / 30) {
        select(targeting.find(camera, pointer));
        targetDirty = false;
        targetElapsed = 0;
      }
      const highlightAnimating = effects.update?.(delta) ?? false;
      return lookMoving || targetDirty || highlightAnimating;
    },
    get isInspecting() { return Boolean(inspection); },
    targetPoints() { return targeting.targetPoints(camera); },
    refreshTargets() { targeting.refresh(); targetDirty = true; onChange(); },
    refreshPointerTarget() { targetDirty = true; targetElapsed = 0; onChange(); },
    clearTarget() { select(null); },
    resize(aspect) {
      look.resize();
      targetDirty = true;
      inspection?.resize(aspect);
      onChange();
    },
  };
}
