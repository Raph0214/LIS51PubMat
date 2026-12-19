import { createCameraLook } from './cameraLook.js';
import { createTargeting } from './targeting.js';
import { createInspection } from './inspection.js';
import { Vector2 } from 'three';

export function createInteraction({ root, props, camera, canvas, scene, effects, inspectionFactory = createInspection }) {
  const look = createCameraLook(camera, canvas);
  const targeting = createTargeting(root, props);
  const overlay = document.querySelector('#inspection-ui');
  const inspectionCanvas = document.querySelector('#inspection-canvas');
  const title = document.querySelector('#inspection-title');
  const hint = document.querySelector('#control-hint');
  const resetButton = document.querySelector('#new-investigation');
  const message = document.querySelector('#inspection-message');
  let target = null;
  let inspection = null;
  let pointerStart = null;
  let targetElapsed = 0;
  let pointer = null;

  function updatePointer(event) {
    if (event.pointerType === 'touch') return;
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
    select(null);
    look.setEnabled(false);
    inspection = inspectionFactory(selected.object, inspectionCanvas, scene.environment, camera.aspect);
    title.textContent = selected.label;
    message.textContent = selected.object.userData.inspectionMessage ?? '';
    message.hidden = !message.textContent;
    overlay.hidden = false;
    hint.hidden = resetButton.hidden = true;
    document.querySelector('#close-inspection').focus();
  }

  function close() {
    if (!inspection) return;
    inspection.dispose();
    inspection = null;
    overlay.hidden = true;
    hint.hidden = resetButton.hidden = false;
    look.setEnabled(true);
    canvas.focus();
  }

  canvas.addEventListener('pointerdown', (event) => {
    updatePointer(event);
    pointerStart = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointermove', updatePointer);
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    select(null);
  });
  canvas.addEventListener('click', (event) => {
    if (inspection || !pointerStart) return;
    if (Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) < 5) {
      select(targeting.find(camera, pointer));
      open();
    }
  });
  document.querySelector('#close-inspection').addEventListener('click', close);
  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (inspection && event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (!inspection && event.key.toLowerCase() === 'e') {
      select(targeting.find(camera, pointer));
      open();
    }
  });
  return {
    update(delta) {
      if (inspection) {
        inspection.render();
        return;
      }
      look.update(delta);
      targetElapsed += delta;
      if (targetElapsed >= 1 / 30) {
        select(targeting.find(camera, pointer));
        targetElapsed = 0;
      }
    },
    refreshTargets() { targeting.refresh(); },
    clearTarget() { select(null); },
    resize(aspect) { inspection?.resize(aspect); },
  };
}
