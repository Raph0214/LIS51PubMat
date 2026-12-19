export function createPointerHints({ document: doc = document, canLook, delay = 450, schedule = setTimeout, cancel = clearTimeout }) {
  const hint = doc.querySelector('#scene-cursor');
  let timer;
  let position;

  function hide() {
    cancel(timer);
    hint.hidden = true;
  }

  function moved(event) {
    hide();
    if (event.pointerType !== 'mouse') return;
    position = { x: event.clientX, y: event.clientY };
    timer = schedule(() => {
      const element = doc.elementFromPoint(position.x, position.y);
      const inspecting = element?.id === 'inspection-canvas';
      if (!inspecting && !(element?.id === 'office' && canLook())) return;
      hint.textContent = inspecting ? 'Drag to rotate' : 'Drag to look | Click or press E to inspect';
      hint.hidden = false;
      hint.style.left = Math.max(8, Math.min(position.x + 12, doc.documentElement.clientWidth - hint.offsetWidth - 8)) + 'px';
      hint.style.top = Math.max(8, Math.min(position.y + 14, doc.documentElement.clientHeight - 32)) + 'px';
    }, delay);
  }

  doc.addEventListener('pointermove', moved, true);
  doc.addEventListener('pointerdown', moved, true);
  doc.addEventListener('pointerout', (event) => { if (!event.relatedTarget) hide(); }, true);
  return { hide };
}
