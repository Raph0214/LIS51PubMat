function makeSessionId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const value = Math.floor(Math.random() * 16);
    return (character === 'x' ? value : (value & 0x3) | 0x8).toString(16);
  });
}

function validEndpoint(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.toString() : '';
  } catch {
    return '';
  }
}

export function createTelemetry({
  endpoint = '',
  fetcher = globalThis.fetch,
  sessionId = makeSessionId(),
  sendBeacon = globalThis.navigator?.sendBeacon?.bind(globalThis.navigator),
  BlobClass = globalThis.Blob,
  now = Date.now,
  technicalDedupeMs = 60_000,
} = {}) {
  const target = validEndpoint(endpoint);
  let closeSent = false;
  let deliveryQueue = Promise.resolve();
  const recentTechnicalErrors = new Map();
  const maxTechnicalFingerprints = 100;

  function createPayload(event, data) {
    return JSON.stringify({ sessionId, event, timestamp: new Date(now()).toISOString(), data });
  }

  function emit(event, data = {}) {
    if (!target || typeof fetcher !== 'function') return;
    try {
      const body = createPayload(event, data);
      deliveryQueue = deliveryQueue.then(() => fetcher(target, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body,
      })).catch(() => {});
    } catch {
      // Telemetry is best effort and must not affect the game.
    }
  }

  function emitTechnical(event, data = {}, error = null) {
    const parts = [event, data.source, data.errorName, error?.name, error?.message, error?.stack];
    const signature = parts.map((part) => String(part ?? '')).join('\u001f');
    // Keep only a short local fingerprint; raw error details never leave the browser.
    let fingerprint = 2166136261;
    for (let index = 0; index < signature.length; index++) {
      fingerprint ^= signature.charCodeAt(index);
      fingerprint = Math.imul(fingerprint, 16777619);
    }
    const key = (fingerprint >>> 0).toString(16);
    const time = now();
    for (const [previousKey, timestamp] of recentTechnicalErrors) {
      if (time - timestamp >= technicalDedupeMs) recentTechnicalErrors.delete(previousKey);
    }
    const previousTime = recentTechnicalErrors.get(key);
    if (previousTime !== undefined && time - previousTime < technicalDedupeMs) return false;
    if (recentTechnicalErrors.size >= maxTechnicalFingerprints) {
      recentTechnicalErrors.delete(recentTechnicalErrors.keys().next().value);
    }
    recentTechnicalErrors.set(key, time);
    emit(event, data);
    return true;
  }

  function close() {
    if (closeSent) return;
    closeSent = true;
    if (!target) return;

    try {
      const body = createPayload('game_closed', {});
      if (typeof sendBeacon === 'function' && typeof BlobClass === 'function') {
        try {
          if (sendBeacon(target, new BlobClass([body], { type: 'text/plain' }))) return;
        } catch {
          // Fall back to a keepalive fetch when the browser cannot queue a beacon.
        }
      }
      if (typeof fetcher !== 'function') return;
      Promise.resolve(fetcher(target, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body,
      })).catch(() => {});
    } catch {
      // Page dismissal logging is best effort.
    }
  }

  function open() {
    closeSent = false;
    emit('game_opened');
  }

  return { sessionId, emit, emitTechnical, open, close };
}

export function attachPageLifecycle(telemetry, windowTarget = globalThis.window, onClose = null) {
  const open = () => telemetry.open();
  const close = (event) => {
    if (!event?.persisted) {
      try { onClose?.(); } catch {
        // Investigation finalization is best effort during page dismissal.
      }
    }
    telemetry.close();
  };
  windowTarget?.addEventListener?.('pageshow', open);
  windowTarget?.addEventListener?.('pagehide', close);
  windowTarget?.addEventListener?.('beforeunload', close);
  return () => {
    windowTarget?.removeEventListener?.('pageshow', open);
    windowTarget?.removeEventListener?.('pagehide', close);
    windowTarget?.removeEventListener?.('beforeunload', close);
  };
}
