const TRACKS = new Set([
  'Librarianship', 'Archiving', 'Information Technology', 'Health Information', 'Legal Information', 'Finance',
]);
const CLUES = new Set(['Ledger', 'Audit Trail', 'Statistical Report', 'Membership Agreement', 'Preservation Sleeve']);
const ERROR_NAMES = new Set([
  'Error', 'TypeError', 'SyntaxError', 'ReferenceError', 'RangeError', 'URIError', 'EvalError',
  'UnhandledRejection', 'WebGLInitializationError', 'AssetLoadingError', 'RuntimeError',
]);
const TECHNICAL_SOURCES = new Set([
  'window_error', 'unhandled_rejection', 'webgl_initialization', 'render_loop',
  'investigation_setup', 'scene_loading', 'lighting_setup', 'dialogue_transition',
]);
const MAX_BODY_BYTES = 4096;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function response(body, status, origin) {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Vary': 'Origin',
  });
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type');
    headers.set('Access-Control-Max-Age', '600');
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

function allowedOrigins(env) {
  return new Set(String(env.ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean));
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function hasExactKeys(value, expected) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === expected.length
    && expected.every((key) => Object.hasOwn(value, key));
}

function track(value) { return typeof value === 'string' && TRACKS.has(value); }
function clue(value) { return typeof value === 'string' && CLUES.has(value); }

function validatePayload(payload) {
  if (!hasExactKeys(payload, ['sessionId', 'event', 'data']) || !SESSION_ID.test(payload.sessionId)) return null;
  const { event, data } = payload;
  if (typeof event !== 'string' || !data || typeof data !== 'object' || Array.isArray(data)) return null;

  if (event === 'game_opened' || event === 'game_closed' || event === 'investigation_started') {
    return hasExactKeys(data, []) ? 'gameplay' : null;
  }
  if (event === 'target_track_generated' || event === 'track_selected') {
    return hasExactKeys(data, ['track']) && track(data.track) ? 'gameplay' : null;
  }
  if (event === 'evidence_confirmed' || event === 'evidence_eliminated') {
    return hasExactKeys(data, ['clue']) && clue(data.clue) ? 'gameplay' : null;
  }
  if (event === 'investigation_completed') {
    return hasExactKeys(data, ['result', 'selectedTrack', 'targetTrack'])
      && ['correct', 'incorrect'].includes(data.result)
      && track(data.selectedTrack) && track(data.targetTrack)
      && (data.result === 'correct') === (data.selectedTrack === data.targetTrack) ? 'gameplay' : null;
  }
  if (event === 'answer_correct' || event === 'answer_incorrect') {
    const valid = hasExactKeys(data, ['selectedTrack', 'targetTrack']) && track(data.selectedTrack) && track(data.targetTrack);
    if (!valid) return null;
    return (event === 'answer_correct') === (data.selectedTrack === data.targetTrack) ? 'gameplay' : null;
  }
  if (event === 'javascript_error' || event === 'unhandled_rejection' || event === 'runtime_failure') {
    return hasExactKeys(data, ['source', 'errorName'])
      && TECHNICAL_SOURCES.has(data.source) && ERROR_NAMES.has(data.errorName) ? 'technical' : null;
  }
  if (event === 'asset_load_failure') {
    return hasExactKeys(data, ['asset']) && typeof data.asset === 'string'
      && /^[a-zA-Z0-9._-]{1,96}$/.test(data.asset) ? 'technical' : null;
  }
  return null;
}

function discordEmbed(payload) {
  const { event, data, sessionId } = payload;
  const session = sessionId.slice(0, 8);
  const fields = [];
  let title;
  let color = 0x827249;
  if (event === 'game_opened') title = 'Game opened';
  else if (event === 'game_closed') title = 'Game closed';
  else if (event === 'investigation_started') title = 'Investigation started';
  else if (event === 'target_track_generated') {
    title = 'Target track generated';
    fields.push({ name: 'Target track', value: data.track, inline: true });
  } else if (event === 'evidence_confirmed' || event === 'evidence_eliminated') {
    title = event === 'evidence_confirmed' ? 'Evidence confirmed' : 'Evidence eliminated';
    fields.push({ name: 'Clue', value: data.clue, inline: true });
  } else if (event === 'track_selected') {
    title = 'Track selected';
    fields.push({ name: 'Track', value: data.track, inline: true });
  } else if (event === 'investigation_completed') {
    title = 'Investigation completed';
    fields.push(
      { name: 'Result', value: data.result, inline: true },
      { name: 'Selected track', value: data.selectedTrack, inline: true },
      { name: 'Target track', value: data.targetTrack, inline: true },
    );
  } else if (event === 'answer_correct' || event === 'answer_incorrect') {
    title = event === 'answer_correct' ? 'Answer correct' : 'Answer incorrect';
    fields.push(
      { name: 'Selected track', value: data.selectedTrack, inline: true },
      { name: 'Target track', value: data.targetTrack, inline: true },
    );
  }

  const technical = ['javascript_error', 'unhandled_rejection', 'asset_load_failure', 'runtime_failure'].includes(event);
  if (technical) {
    color = 0x9b4f4f;
    title = event === 'javascript_error' ? 'Uncaught JavaScript error'
      : event === 'unhandled_rejection' ? 'Unhandled promise rejection'
        : event === 'asset_load_failure' ? 'Game asset failed to load' : 'Runtime failure';
    if (event === 'asset_load_failure') fields.push({ name: 'Asset', value: data.asset, inline: true });
    else fields.push(
      { name: 'Error type', value: data.errorName, inline: true },
      { name: 'Source', value: data.source, inline: true },
    );
  }

  return {
    title,
    color,
    timestamp: new Date().toISOString(),
    ...(fields.length ? { fields } : {}),
    footer: { text: `Session ${session}` },
  };
}

export async function handleRequest(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin || !allowedOrigins(env).has(origin)) return response({ error: 'Request not allowed.' }, 403);
  if (request.method === 'OPTIONS') return response({}, 204, origin);
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405, origin);
  const clientIp = request.headers.get('CF-Connecting-IP');
  if (!clientIp || !env.LOG_RATE_LIMITER) return response({ error: 'Request unavailable.' }, 503, origin);
  try {
    const rateLimit = await env.LOG_RATE_LIMITER.limit({ key: clientIp });
    if (!rateLimit || typeof rateLimit.success !== 'boolean') {
      return response({ error: 'Request unavailable.' }, 503, origin);
    }
    if (!rateLimit.success) return response({ error: 'Request limit exceeded.' }, 429, origin);
  } catch {
    return response({ error: 'Request unavailable.' }, 503, origin);
  }
  const contentType = request.headers.get('Content-Type')?.toLowerCase() ?? '';
  if (!contentType.startsWith('application/json') && !contentType.startsWith('text/plain')) {
    return response({ error: 'Invalid request.' }, 415, origin);
  }
  const length = Number(request.headers.get('Content-Length') ?? 0);
  if (length > MAX_BODY_BYTES) return response({ error: 'Invalid request.' }, 413, origin);
  const payload = await readBody(request);
  if (!payload) return response({ error: 'Invalid request.' }, 400, origin);
  const channel = validatePayload(payload);
  if (!channel) return response({ error: 'Invalid event.' }, 400, origin);
  const webhook = channel === 'gameplay' ? env.GAMEPLAY_DISCORD_WEBHOOK : env.TECHNICAL_DISCORD_WEBHOOK;
  if (typeof webhook !== 'string' || webhook.length === 0) return response({ error: 'Logging unavailable.' }, 503, origin);
  try {
    const delivered = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embeds: [discordEmbed(payload)], allowed_mentions: { parse: [] } }),
    });
    if (!delivered.ok) return response({ error: 'Logging unavailable.' }, 502, origin);
  } catch {
    return response({ error: 'Logging unavailable.' }, 502, origin);
  }
  return response({ accepted: true }, 202, origin);
}

export default { fetch: handleRequest };
