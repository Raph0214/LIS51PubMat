const TRACKS = new Set([
  'Librarianship', 'Archiving', 'Information Technology', 'Health Information', 'Legal Information', 'Finance',
]);
const TRACK_ORDER = ['Librarianship', 'Archiving', 'Information Technology', 'Health Information', 'Legal Information', 'Finance'];
const CLUES = new Set(['Ledger', 'Audit Trail', 'Statistical Report', 'Membership Agreement', 'Preservation Sleeve']);
const EVIDENCE = ['Ledger', 'Audit Trail', 'Statistical Report', 'Membership Agreement', 'Preservation Sleeve'];
const STATUSES = new Set(['unmarked', 'confirmed', 'eliminated']);
const TRACK_STATUSES = new Set(['possible', 'eliminated', 'selected']);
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
function validTrackStatuses(value, selectedTrack) {
  if (!hasExactKeys(value, TRACK_ORDER) || !TRACK_ORDER.every((name) => TRACK_STATUSES.has(value[name]))) return false;
  const selected = TRACK_ORDER.filter((name) => value[name] === 'selected');
  return selectedTrack === null
    ? selected.length === 0
    : selected.length === 1 && selected[0] === selectedTrack;
}
function duration(value) { return Number.isInteger(value) && value >= 0 && value <= 31_536_000; }

function shortenedIp(value) {
  if (!value.includes(':')) return `${value.split('.').slice(0, 2).join('.')}.xxx.xxx`;
  if (value.startsWith('::')) {
    const first = value.slice(2).split(':').find((group) => /^[0-9a-f]{1,4}$/i.test(group));
    return first ? `::${first}…` : '::…';
  }
  return `${value.split(':').slice(0, 2).join(':')}:…`;
}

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
  if (event === 'investigation_ended') {
    return hasExactKeys(data, ['targetTrack', 'durationSeconds'])
      && track(data.targetTrack) && duration(data.durationSeconds) ? 'gameplay' : null;
  }
  if (event === 'journal_updated') {
    const directItem = data.directItem;
    const validDirectItem = hasExactKeys(directItem, ['section', 'name'])
      && (directItem.section === 'evidence' ? clue(directItem.name)
        : directItem.section === 'tracks' ? track(directItem.name) : false);
    const validChangedTracks = Array.isArray(data.changedTracks)
      && data.changedTracks.length <= TRACK_ORDER.length
      && data.changedTracks.every(track)
      && new Set(data.changedTracks).size === data.changedTracks.length;
    return hasExactKeys(data, ['targetTrack', 'durationSeconds', 'evidenceStatuses', 'selectedTrack', 'trackStatuses', 'directItem', 'changedTracks'])
      && track(data.targetTrack) && duration(data.durationSeconds)
      && validEvidenceStatuses(data.evidenceStatuses)
      && (data.selectedTrack === null || track(data.selectedTrack))
      && validTrackStatuses(data.trackStatuses, data.selectedTrack)
      && validDirectItem && validChangedTracks
      ? 'gameplay' : null;
  }
  if (event === 'investigation_completed') {
    return hasExactKeys(data, ['result', 'selectedTrack', 'targetTrack', 'evidenceStatuses', 'trackStatuses', 'durationSeconds'])
      && ['correct', 'incorrect'].includes(data.result)
      && (data.selectedTrack === null || track(data.selectedTrack)) && track(data.targetTrack)
      && validEvidenceStatuses(data.evidenceStatuses)
      && validTrackStatuses(data.trackStatuses, data.selectedTrack)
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

function evidenceField(data) {
  const markers = { confirmed: '✅', eliminated: '❌', unmarked: '▫️' };
  const lines = EVIDENCE.map((name) => {
    const status = data.evidenceStatuses[name];
    const changed = data.directItem?.section === 'evidence' && data.directItem.name === name ? '**' : '';
    return `${markers[status]} ${name}${changed}`;
  }).join('\n');
  return { name: 'Evidence', value: lines, inline: true };
}

function trackField(data) {
  const markers = { selected: '✅', eliminated: '❌', possible: '▫️' };
  return {
    name: 'Tracks',
    value: TRACK_ORDER.map((name) => {
      const changed = data.directItem?.section === 'tracks' && data.directItem.name === name ? '**'
        : data.changedTracks?.includes(name) ? '*' : '';
      return `${markers[data.trackStatuses[name]]} ${name}${changed}`;
    }).join('\n'),
    inline: true,
  };
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes ? `${minutes}m ${remainder}s` : `${remainder}s`;
}

export function discordEmbed(payload, clientIp) {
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
  else if (event === 'investigation_ended') {
    title = 'Investigation Ended';
    fields.push(
      { name: 'Duration', value: formatDuration(data.durationSeconds) },
      { name: 'Target Track', value: data.targetTrack },
    );
  } else if (event === 'journal_updated') {
    title = 'Journal Updated';
    fields.push(
      { name: 'Result', value: 'Ongoing', inline: true },
      { name: 'Duration', value: formatDuration(data.durationSeconds), inline: true },
      { name: 'Target Track', value: data.targetTrack },
      evidenceField(data),
      trackField(data),
    );
  } else if (event === 'investigation_completed') {
    title = 'Investigation Completed';
    fields.push(
      { name: 'Result', value: data.result === 'correct' ? ':white_check_mark: Correct' : ':x: Incorrect', inline: true },
      { name: 'Duration', value: formatDuration(data.durationSeconds), inline: true },
      { name: 'Target Track', value: data.targetTrack },
      evidenceField(data),
      trackField(data),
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

  return {
    title,
    color,
    timestamp,
    footer: { text: `${shortenedIp(clientIp)} • ${sessionId.slice(0, 8)}` },
    ...(fields.length ? { fields } : {}),
  };
}

function validClientIp(value) {
  if (typeof value !== 'string' || value.length > 45) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) {
    return value.split('.').every((part) => Number(part) <= 255);
  }
  if (!value.includes(':')) return false;
  try { return new URL(`http://[${value}]/`).hostname.startsWith('['); } catch { return false; }
}

export async function handleRequest(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin || !allowedOrigins(env).has(origin)) return response({ error: 'Request not allowed.' }, 403);
  if (request.method === 'OPTIONS') return response({}, 204, origin);
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405, origin);
  const clientIp = request.headers.get('CF-Connecting-IP');
  if (!validClientIp(clientIp) || !env.LOG_RATE_LIMITER) return response({ error: 'Request unavailable.' }, 503, origin);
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
      body: JSON.stringify({ embeds: [discordEmbed(payload, clientIp)], allowed_mentions: { parse: [] } }),
    });
    if (!delivered.ok) return response({ error: 'Logging unavailable.' }, 502, origin);
  } catch {
    return response({ error: 'Logging unavailable.' }, 502, origin);
  }
  return response({ accepted: true }, 202, origin);
}

export default { fetch: handleRequest };
