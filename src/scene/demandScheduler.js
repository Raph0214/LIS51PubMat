export function createDemandScheduler(renderFrame, {
  requestFrame = (callback) => requestAnimationFrame(callback),
  cancelFrame = (id) => cancelAnimationFrame(id),
} = {}) {
  let frameId = null;
  let lastTime = null;
  let running = false;
  let wakeRequested = false;

  function schedule() {
    if (frameId !== null || running) return;
    frameId = requestFrame((time) => {
      frameId = null;
      running = true;
      const delta = lastTime === null ? 0 : Math.max((time - lastTime) / 1000, 0);
      let keepRendering;
      try {
        keepRendering = renderFrame(time, delta);
      } catch (error) {
        lastTime = null;
        wakeRequested = false;
        running = false;
        throw error;
      }
      lastTime = keepRendering ? time : null;
      running = false;
      if (keepRendering || wakeRequested) {
        wakeRequested = false;
        schedule();
      }
    });
  }

  return {
    wake() {
      if (running) wakeRequested = true;
      else schedule();
    },
    cancel() {
      if (frameId !== null) cancelFrame(frameId);
      frameId = null;
      lastTime = null;
      wakeRequested = false;
    },
    get isScheduled() { return frameId !== null; },
  };
}
