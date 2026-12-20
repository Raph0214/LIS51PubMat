const TRACKS = new Set([
  'Librarianship', 'Archiving', 'Information Technology', 'Health Information', 'Legal Information', 'Finance',
]);
const CLUES = new Set(['Ledger', 'Audit Trail', 'Statistical Report', 'Membership Agreement', 'Preservation Sleeve']);
const EVIDENCE = ['Ledger', 'Audit Trail', 'Statistical Report', 'Membership Agreement', 'Preservation Sleeve'];
const STATUSES = new Set(['unmarked', 'confirmed', 'eliminated']);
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
function validTimestamp(value) {
  if (typeof value !== 'string') return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}
function validEvidenceStatuses(value) {
  return hasExactKeys(value, EVIDENCE) && EVIDENCE.every((name) => STATUSES.has(value[name]));
}
function duration(value) { return Number.isInteger(value) && value >= 0 && value <= 31_536_000; }

function validatePayload(payload) {
  if (!hasExactKeys(payload, ['sessionId', 'event', 'timestamp', 'data'])
    || typeof payload.sessionId !== 'string' || !SESSION_ID.test(payload.sessionId)
    || !validTimestamp(payload.timestamp)) return null;
  const { event, data } = payload;
  if (typeof event !== 'string' || !data || typeof data !== 'object' || Array.isArray(data)) return null;

  if (event === 'game_opened' || event === 'game_closed') {
    return hasExactKeys(data, []) ? 'gameplay' : null;
  }
  if (event === 'investigation_started') {
    return hasExactKeys(data, ['targetTrack']) && track(data.targetTrack) ? 'gameplay' : null;
  }
  if (event === 'investigation_restarted') {
    return hasExactKeys(data, []) ? 'gameplay' : null;
  }
  if (event === 'investigation_ended') {
    return hasExactKeys(data, ['targetTrack', 'durationSeconds'])
      && track(data.targetTrack) && duration(data.durationSeconds) ? 'gameplay' : null;
  }
  if (event === 'evidence_updated') {
    return hasExactKeys(data, ['clue', 'targetTrack', 'status', 'evidenceStatuses'])
      && clue(data.clue) && track(data.targetTrack) && STATUSES.has(data.status)
      && validEvidenceStatuses(data.evidenceStatuses) && data.evidenceStatuses[data.clue] === data.status
      ? 'gameplay' : null;
  }
  if (event === 'track_selection_updated') {
    return hasExactKeys(data, ['selectedTrack', 'targetTrack', 'evidenceStatuses'])
      && (data.selectedTrack === null || track(data.selectedTrack))
      && track(data.targetTrack) && validEvidenceStatuses(data.evidenceStatuses)
      ? 'gameplay' : null;
  }
  if (event === 'investigation_completed') {
    return hasExactKeys(data, ['result', 'selectedTrack', 'targetTrack', 'evidenceStatuses', 'durationSeconds'])
      && ['correct', 'incorrect'].includes(data.result)
      && (data.selectedTrack === null || track(data.selectedTrack)) && track(data.targetTrack)
      && validEvidenceStatuses(data.evidenceStatuses)
      && duration(data.durationSeconds)
      && (data.result === 'correct') === (data.selectedTrack !== null && data.selectedTrack === data.targetTrack)
      ? 'gameplay' : null;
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

function hslToRgb(hue, saturation, lightness) {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const section = hue / 60;
  const secondary = chroma * (1 - Math.abs((section % 2) - 1));
  const [red, green, blue] = section < 1 ? [chroma, secondary, 0]
    : section < 2 ? [secondary, chroma, 0]
      : section < 3 ? [0, chroma, secondary]
        : section < 4 ? [0, secondary, chroma]
          : section < 5 ? [secondary, 0, chroma] : [chroma, 0, secondary];
  const offset = lightness - chroma / 2;
  return [red, green, blue].map((component) => Math.round((component + offset) * 255));
}

export function sessionAccentColor(sessionId) {
  let hash = 2166136261;
  for (let index = 0; index < sessionId.length; index++) {
    hash ^= sessionId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const hue = (hash >>> 0) % 360;
  return hslToRgb(hue, 0.58, 0.52).reduce((color, channel) => (color << 8) | channel, 0);
}

function evidenceFields(data, selectedTrack) {
  const markers = { confirmed: '✅', eliminated: '❌', unmarked: '▫️' };
  const labels = EVIDENCE.map((name) => {
    const status = data.evidenceStatuses[name];
    const label = status === 'confirmed' ? 'Confirmed' : status === 'eliminated' ? 'Crossed Off' : 'Unmarked';
    const line = `${markers[status]} ${name} — ${label}`;
    if (status === 'confirmed') return `\u001b[2;32m${line}\u001b[0m`;
    if (status === 'eliminated') return `\u001b[2;31m${line}\u001b[0m`;
    return line;
  }).join('\n');
  const selected = [selectedTrack ?? 'None', '\u200b', '\u200b', '\u200b', '\u200b'].join('\n');
  return [
    { name: 'Evidence', value: `\`\`\`ansi\n${labels}\n\`\`\``, inline: true },
    { name: 'Track Selected', value: selected, inline: true },
  ];
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes ? `${minutes}m ${remainder}s` : `${remainder}s`;
}

export function discordEmbed(payload) {
  const { event, data, sessionId, timestamp } = payload;
  const fields = [];
  let title;
  let color = sessionAccentColor(sessionId);
  if (event === 'game_opened') title = 'Game Opened';
  else if (event === 'game_closed') title = 'Game Closed';
  else if (event === 'investigation_started') {
    title = 'Investigation Started';
    fields.push({ name: 'Target Track', value: data.targetTrack });
  }
  else if (event === 'investigation_restarted') title = 'Investigation Restarted';
  else if (event === 'investigation_ended') {
    title = 'Investigation Ended';
    fields.push({ name: 'Target Track', value: data.targetTrack });
    fields.push({ name: 'Duration', value: formatDuration(data.durationSeconds), inline: true });
  } else if (event === 'evidence_updated') {
    title = 'Evidence Updated';
    fields.push({ name: 'Target Track', value: data.targetTrack });
    fields.push(...evidenceFields(data, '---'));
  } else if (event === 'track_selection_updated') {
    title = 'Track Selection Updated';
    fields.push({ name: 'Target Track', value: data.targetTrack });
    fields.push(...evidenceFields(data, data.selectedTrack));
  } else if (event === 'investigation_completed') {
    title = 'Investigation Completed';
    fields.push(
      { name: 'Result', value: data.result === 'correct' ? ':white_check_mark: Correct' : ':x: Incorrect', inline: true },
      { name: 'Duration', value: formatDuration(data.durationSeconds), inline: true },
      { name: 'Target Track', value: data.targetTrack },
      ...evidenceFields(data, data.selectedTrack),
    );
  }

  const technical = ['javascript_error', 'unhandled_rejection', 'asset_load_failure', 'runtime_failure'].includes(event);
  if (technical) {
    title = event === 'javascript_error' ? 'Uncaught JavaScript Error'
      : event === 'unhandled_rejection' ? 'Unhandled Promise Rejection'
        : event === 'asset_load_failure' ? 'Game Asset Failed to Load' : 'Runtime Failure';
    if (event === 'asset_load_failure') fields.push({ name: 'Asset', value: data.asset, inline: true });
    else fields.push(
      { name: 'Error Type', value: data.errorName, inline: true },
      { name: 'Source', value: data.source, inline: true },
    );
  }

  // Discord footers do not render Markdown. Use a final inline field so the
  // session ID is genuinely code-formatted; the native embed timestamp stays
  // in Discord's bottom-right timestamp position.
  fields.push({ name: 'Session ID', value: `\`${sessionId}\``, inline: true });

  return {
    title,
    color,
    timestamp,
    fields,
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
