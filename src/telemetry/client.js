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
} = {}) {
  const target = validEndpoint(endpoint);
  let closeSent = false;

  function emit(event, data = {}) {
    if (!target || typeof fetcher !== 'function') return;
    try {
      const body = JSON.stringify({ sessionId, event, data });
      Promise.resolve().then(() => fetcher(target, {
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

  function close() {
    if (closeSent) return;
    closeSent = true;
    if (!target) return;

    try {
      const body = JSON.stringify({ sessionId, event: 'game_closed', data: {} });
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

  return { sessionId, emit, open, close };
}

export function attachPageLifecycle(telemetry, windowTarget = globalThis.window) {
  const open = () => telemetry.open();
  const close = () => telemetry.close();
  windowTarget?.addEventListener?.('pageshow', open);
  windowTarget?.addEventListener?.('pagehide', close);
  windowTarget?.addEventListener?.('beforeunload', close);
  return () => {
    windowTarget?.removeEventListener?.('pageshow', open);
    windowTarget?.removeEventListener?.('pagehide', close);
    windowTarget?.removeEventListener?.('beforeunload', close);
  };
}
