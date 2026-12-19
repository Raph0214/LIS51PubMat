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
      if (doc.defaultView?.matchMedia('(pointer: coarse), (hover: none)').matches) return;
      if (!inspecting && !(element?.id === 'office' && canLook())) return;
      hint.innerHTML = inspecting ? 'Drag to rotate | Scroll to zoom' : 'Drag to look | Click or press <kbd>E</kbd> to inspect';
      hint.hidden = false;
      hint.style.left = Math.max(8, Math.min(position.x - hint.offsetWidth / 2, doc.documentElement.clientWidth - hint.offsetWidth - 8)) + 'px';
      const below = position.y + 16;
      const top = below + hint.offsetHeight + 8 <= doc.documentElement.clientHeight
        ? below : Math.max(8, position.y - hint.offsetHeight - 12);
      hint.style.top = top + 'px';
    }, delay);
  }

  doc.addEventListener('pointermove', moved, true);
  doc.addEventListener('pointerdown', moved, true);
  doc.addEventListener('keydown', hide, true);
  doc.addEventListener('pointerout', (event) => { if (!event.relatedTarget) hide(); }, true);
  return { hide };
}
