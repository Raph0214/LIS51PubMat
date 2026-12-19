import { createCameraLook } from './cameraLook.js';
import { createTargeting } from './targeting.js';
import { createInspection } from './inspection.js';

export function createInteraction({ root, props, camera, canvas, scene, effects }) {
  const look = createCameraLook(camera, canvas);
  const targeting = createTargeting(root, props);
  const prompt = document.querySelector('#target-prompt');
  const overlay = document.querySelector('#inspection-ui');
  const title = document.querySelector('#inspection-title');
  const reticle = document.querySelector('#reticle');
  const hint = document.querySelector('#control-hint');
  const resetButton = document.querySelector('#new-investigation');
  const message = document.querySelector('#inspection-message');
  let target = null;
  let inspection = null;
  let pointerStart = null;
  let targetElapsed = 0;

  function select(next) {
    if (next?.object === target?.object) return;
    target = next;
    effects.highlight(target?.object ?? null);
    prompt.textContent = target?.label ?? '';
    prompt.hidden = !target;
    reticle.classList.toggle('targeted', Boolean(target));
  }

  function open() {
    if (!target || inspection) return;
    const selected = target;
    select(null);
    look.setEnabled(false);
    inspection = createInspection(selected.object, canvas, scene.environment, camera.aspect);
    effects.setView(inspection.scene, inspection.camera);
    title.textContent = selected.label;
    message.textContent = selected.object.userData.inspectionMessage ?? '';
    message.hidden = !message.textContent;
    overlay.hidden = false;
    reticle.hidden = hint.hidden = resetButton.hidden = true;
    document.querySelector('#close-inspection').focus();
  }

  function close() {
    if (!inspection) return;
    effects.setView(scene, camera);
    inspection.dispose();
    inspection = null;
    overlay.hidden = true;
    reticle.hidden = hint.hidden = resetButton.hidden = false;
    look.setEnabled(true);
    canvas.focus();
  }

  canvas.addEventListener('pointerdown', (event) => {
    pointerStart = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('click', (event) => {
    if (inspection || !pointerStart) return;
    if (Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) < 5) open();
  });
  document.querySelector('#close-inspection').addEventListener('click', close);
  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (inspection && event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (!inspection && event.key.toLowerCase() === 'e') {
      open();
    }
  });
  return {
    update(delta) {
      if (inspection) return;
      look.update(delta);
      targetElapsed += delta;
      if (targetElapsed >= 1 / 30) {
        select(targeting.find(camera));
        targetElapsed = 0;
      }
    },
    refreshTargets() { targeting.refresh(); },
    clearTarget() { select(null); },
    resize(aspect) { inspection?.resize(aspect); },
  };
}
