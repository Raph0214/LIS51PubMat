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

export function createTelemetry({ endpoint = '', fetcher = globalThis.fetch, sessionId = makeSessionId() } = {}) {
  const target = validEndpoint(endpoint);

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

  return { sessionId, emit };
}
