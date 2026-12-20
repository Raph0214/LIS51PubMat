import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { attachPageLifecycle, createTelemetry } from '../src/telemetry/client.js';
import { discordEmbed, handleRequest, sessionAccentColor } from '../worker/src/index.js';

const sessionId = '8ef82163-0b6e-4c21-9c20-6b005be12831';
const eventTimestamp = '2026-12-21T02:00:00.000Z';
const secondSessionId = '20b29228-9f7b-4dd4-b180-3c0c828f9b81';
const clientIp = '203.0.113.10';
const shortIp = '203.0.xxx.xxx';
const shortSessionId = sessionId.slice(0, 8);
const trackStatuses = (selectedTrack = null, eliminatedTracks = []) => Object.fromEntries([
  'Librarianship', 'Archiving', 'Information Technology', 'Health Information', 'Legal Information', 'Finance',
].map((name) => [name, name === selectedTrack ? 'selected' : eliminatedTracks.includes(name) ? 'eliminated' : 'possible']));
const evidenceStatuses = {
  Ledger: 'confirmed',
  'Audit Trail': 'eliminated',
  'Statistical Report': 'unmarked',
  'Membership Agreement': 'confirmed',
  'Preservation Sleeve': 'unmarked',
};
const journalData = (overrides = {}) => ({
  targetTrack: 'Finance', durationSeconds: 74, evidenceStatuses, selectedTrack: null,
  trackStatuses: trackStatuses(), directItem: { section: 'evidence', name: 'Ledger' }, changedTracks: [],
  ...overrides,
});
const payload = (event, data, id = sessionId, timestamp = eventTimestamp) => ({
  sessionId: id, event, timestamp, data,
});
const origins = 'https://raph0214.github.io,http://localhost:5173';
const env = {
  ALLOWED_ORIGINS: origins,
  GAMEPLAY_DISCORD_WEBHOOK: 'gameplay-secret-token',
  TECHNICAL_DISCORD_WEBHOOK: 'technical-secret-token',
  LOG_RATE_LIMITER: { limit: async () => ({ success: true }) },
};

test('Wrangler config declares the compatible 60-per-60-second Worker rate-limit binding', () => {
  const config = readFileSync(new URL('../worker/wrangler.toml', import.meta.url), 'utf8');
  assert.match(config, /^compatibility_date = "2025-06-01"$/m);
  assert.match(config, /^\[\[ratelimits\]\]$/m);
  assert.match(config, /^name = "LOG_RATE_LIMITER"$/m);
  assert.match(config, /^simple = \{ limit = 60, period = 60 \}$/m);
});

test('telemetry client assigns an anonymous session and sends events asynchronously', async () => {
  const calls = [];
  const telemetry = createTelemetry({
    endpoint: 'https://worker.example.workers.dev/',
    fetcher: (...args) => { calls.push(args); return Promise.resolve({ ok: true }); },
  });
  assert.match(telemetry.sessionId, /^[0-9a-f-]{36}$/i);
  telemetry.emit('investigation_started');
  assert.equal(calls.length, 0, 'network work is deferred from the gameplay call stack');
  await Promise.resolve();
  assert.equal(calls.length, 1);
  const [url, request] = calls[0];
  assert.equal(url, 'https://worker.example.workers.dev/');
  assert.equal(request.credentials, 'omit');
  assert.equal(request.method, 'POST');
  const sent = JSON.parse(request.body);
  assert.deepEqual(sent, {
    sessionId: telemetry.sessionId, event: 'investigation_started', data: {}, timestamp: sent.timestamp,
  });
  assert.ok(Number.isFinite(Date.parse(sent.timestamp)));
});

test('telemetry silently ignores an unset endpoint and failed requests', async () => {
  let calls = 0;
  createTelemetry({ fetcher: () => { calls++; } }).emit('investigation_started');
  const telemetry = createTelemetry({
    endpoint: 'https://worker.example.workers.dev/',
    fetcher: () => { calls++; return Promise.reject(new Error('network unavailable')); },
  });
  assert.doesNotThrow(() => telemetry.emit('investigation_started'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls, 1);
});

test('gameplay event requests stay ordered even while an earlier request is pending', async () => {
  const calls = [];
  let resolveFirst;
  const telemetry = createTelemetry({
    endpoint: 'https://worker.example.workers.dev/',
    fetcher: (_url, request) => {
      calls.push(JSON.parse(request.body).event);
      if (calls.length === 1) return new Promise((resolve) => { resolveFirst = resolve; });
      return Promise.resolve({ ok: true });
    },
  });
  telemetry.emit('investigation_ended', { targetTrack: 'Finance', durationSeconds: 42 });
  telemetry.emit('investigation_started', { targetTrack: 'Archiving' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls, ['investigation_ended']);
  resolveFirst({ ok: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls, ['investigation_ended', 'investigation_started']);
});

test('technical telemetry deduplicates identical errors without sending messages or stacks', async () => {
  const calls = [];
  let time = 1_000;
  const telemetry = createTelemetry({
    endpoint: 'https://worker.example.workers.dev/',
    now: () => time,
    fetcher: (...args) => { calls.push(args); return Promise.resolve({ ok: true }); },
  });
  const error = new TypeError('private-looking details');
  error.stack = 'private-looking stack';
  const data = { source: 'unhandled_rejection', errorName: 'TypeError' };
  assert.equal(telemetry.emitTechnical('unhandled_rejection', data, error), true);
  assert.equal(telemetry.emitTechnical('unhandled_rejection', data, error), false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0][1].body, /private-looking/);
  time += 60_000;
  assert.equal(telemetry.emitTechnical('unhandled_rejection', data, error), true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, 2);
});

test('session accent colors are deterministic, shared by a session, and usually distinct', () => {
  assert.equal(sessionAccentColor(sessionId), sessionAccentColor(sessionId));
  assert.notEqual(sessionAccentColor(sessionId), sessionAccentColor(secondSessionId));
  const color = sessionAccentColor(sessionId);
  assert.ok(color >= 0x000000 && color <= 0xffffff);
});

test('approved embeds use session accents, footer metadata, event timestamps and gameplay layouts', () => {
  const opened = discordEmbed(payload('game_opened', {}), clientIp);
  assert.equal(opened.title, 'Game Opened');
  assert.equal(opened.footer.text, `${shortIp} • ${shortSessionId}`);
  assert.equal(opened.fields, undefined);
  assert.equal(opened.timestamp, eventTimestamp);
  assert.doesNotMatch(opened.footer.text, /\*/);
  assert.doesNotMatch(opened.footer.text, /2026-12-21/);
  assert.equal(opened.footer.text.includes(sessionId), false);
  assert.equal(opened.footer.text.includes(clientIp), false);
  assert.equal(opened.color, sessionAccentColor(sessionId));
  assert.equal(discordEmbed(payload('game_closed', {}), clientIp).footer.text, opened.footer.text);
  assert.equal(discordEmbed(payload('game_opened', {}), '2001:db8:85a3::8a2e:370:7334').footer.text,
    `2001:db8:… • ${shortSessionId}`);
  assert.equal(discordEmbed(payload('game_opened', {}), '::ffff:192.0.2.1').footer.text,
    `::ffff… • ${shortSessionId}`);

  const started = discordEmbed(payload('investigation_started', { targetTrack: 'Archiving' }), clientIp);
  assert.deepEqual(started.fields, [{ name: 'Target Track', value: 'Archiving' }]);

  const updated = discordEmbed(payload('journal_updated', journalData({
    trackStatuses: trackStatuses(null, ['Information Technology', 'Legal Information']),
    directItem: { section: 'evidence', name: 'Ledger' }, changedTracks: ['Information Technology', 'Legal Information'],
  })), clientIp);
  assert.equal(updated.title, 'Journal Updated');
  assert.deepEqual(updated.fields.slice(0, 2), [
    { name: 'Result', value: 'Ongoing', inline: true }, { name: 'Duration', value: '1m 14s', inline: true },
  ]);
  assert.deepEqual(updated.fields.map(({ name }) => name), ['Result', 'Duration', 'Target Track', 'Evidence', 'Tracks']);
  assert.equal(updated.fields[2].value, 'Finance');
  assert.equal(updated.fields[2].inline, undefined);
  assert.equal(updated.fields[3].inline, true);
  assert.equal(updated.fields[4].inline, true);
  assert.doesNotMatch(updated.fields[3].value, /```/);
  assert.equal(updated.fields[3].value.includes(String.fromCharCode(27)), false);
  assert.deepEqual(updated.fields[3].value.split('\n'), [
    '✅ Ledger**', '❌ Audit Trail', '▫️ Statistical Report', '✅ Membership Agreement', '▫️ Preservation Sleeve',
  ]);
  assert.doesNotMatch(updated.fields[3].value, /Confirmed|Crossed Off|Unmarked/);
  assert.doesNotMatch(updated.fields[4].value, /Selected|Eliminated|Possible/);
  assert.deepEqual(updated.fields[4].value.split('\n'), [
    '▫️ Librarianship', '▫️ Archiving', '❌ Information Technology*',
    '▫️ Health Information', '❌ Legal Information*', '▫️ Finance',
  ]);

  const selected = discordEmbed(payload('journal_updated', journalData({
    selectedTrack: 'Finance', trackStatuses: trackStatuses('Finance', ['Legal Information']),
    directItem: { section: 'tracks', name: 'Finance' }, changedTracks: ['Finance', 'Legal Information'],
  })), clientIp);
  assert.equal(selected.fields[3].value, updated.fields[3].value.replace('Ledger**', 'Ledger'));
  assert.match(selected.fields[4].value, /✅ Finance\*\*/);
  assert.match(selected.fields[4].value, /❌ Legal Information\*/);

  const unselected = discordEmbed(payload('journal_updated', journalData({
    selectedTrack: null, trackStatuses: trackStatuses(), directItem: { section: 'tracks', name: 'Finance' }, changedTracks: ['Finance'],
  })), clientIp);
  assert.doesNotMatch(unselected.fields[4].value, /Selected|---/);
  assert.equal(unselected.footer.text, `${shortIp} • ${shortSessionId}`);
});

test('all 243 evidence status combinations render in journal order with the correct markers', () => {
  const names = Object.keys(evidenceStatuses);
  const choices = ['unmarked', 'confirmed', 'eliminated'];
  for (let combination = 0; combination < choices.length ** names.length; combination++) {
    let remaining = combination;
    const statuses = {};
    for (const name of names) {
      statuses[name] = choices[remaining % choices.length];
      remaining = Math.floor(remaining / choices.length);
    }
    const field = discordEmbed(payload('journal_updated', journalData({
      selectedTrack: 'Finance', evidenceStatuses: statuses, trackStatuses: trackStatuses('Finance'),
      directItem: { section: 'tracks', name: 'Finance' }, changedTracks: ['Finance'],
    })), clientIp).fields[3];
    const markers = { confirmed: '✅', eliminated: '❌', unmarked: '▫️' };
    const lines = names.map((name) => `${markers[statuses[name]]} ${name}`);
    assert.equal(field.value, lines.join('\n'));
    assert.doesNotMatch(field.value, /```/);
    assert.equal(field.value.includes(String.fromCharCode(27)), false);
  }
});

test('completion results keep green and red indicators independent of the session accent', () => {
  const correct = discordEmbed(payload('investigation_completed', {
    result: 'correct', selectedTrack: 'Finance', targetTrack: 'Finance', evidenceStatuses,
    trackStatuses: trackStatuses('Finance'), durationSeconds: 272,
  }), clientIp);
  const incorrect = discordEmbed(payload('investigation_completed', {
    result: 'incorrect', selectedTrack: 'Archiving', targetTrack: 'Finance', evidenceStatuses,
    trackStatuses: trackStatuses('Archiving'), durationSeconds: 272,
  }, secondSessionId), clientIp);
  assert.equal(correct.fields[0].name, 'Result');
  assert.equal(correct.fields[0].value, ':white_check_mark: Correct');
  assert.equal(correct.fields[0].inline, true);
  assert.equal(correct.fields[1].name, 'Duration');
  assert.equal(correct.fields[1].value, '4m 32s');
  assert.equal(correct.fields[1].inline, true);
  assert.equal(correct.fields[3].name, 'Evidence');
  assert.equal(correct.fields[3].inline, true);
  assert.equal(correct.fields[2].name, 'Target Track');
  assert.equal(correct.fields[2].value, 'Finance');
  assert.equal(correct.fields[4].name, 'Tracks');
  assert.equal(correct.fields[4].inline, true);
  assert.equal(incorrect.fields[0].value, ':x: Incorrect');
  assert.equal(correct.color, sessionAccentColor(sessionId));
  assert.equal(incorrect.color, sessionAccentColor(secondSessionId));
  assert.equal(correct.fields[1].value, incorrect.fields[1].value);
  assert.equal(correct.fields[2].value, incorrect.fields[2].value);
  assert.equal(correct.fields[3].value, incorrect.fields[3].value);
  assert.match(correct.fields[4].value, /✅ Finance/);
  assert.match(incorrect.fields[4].value, /✅ Archiving/);
  const noSelection = discordEmbed(payload('investigation_completed', {
    result: 'incorrect', selectedTrack: null, targetTrack: 'Finance', evidenceStatuses,
    trackStatuses: trackStatuses(), durationSeconds: 12,
  }), clientIp);
  assert.doesNotMatch(noSelection.fields[4].value, /Selected/);
});

test('technical embeds share the session accent and use their event timestamp', () => {
  const technical = discordEmbed(payload('runtime_failure', {
    source: 'render_loop', errorName: 'RuntimeError',
  }), clientIp);
  const gameplay = discordEmbed(payload('game_opened', {}), clientIp);
  assert.equal(technical.color, gameplay.color);
  assert.equal(technical.timestamp, eventTimestamp);
  assert.equal(technical.title, 'Runtime Failure');
  assert.deepEqual(technical.fields, [
    { name: 'Error Type', value: 'RuntimeError', inline: true },
    { name: 'Source', value: 'render_loop', inline: true },
  ]);
  assert.equal(technical.footer.text, `${shortIp} • ${shortSessionId}`);
});

test('page lifecycle logs opening and deduplicates close events while reusing its session', async () => {
  const handlers = new Map();
  const page = {
    addEventListener(name, callback) { handlers.set(name, callback); },
    removeEventListener(name, callback) { if (handlers.get(name) === callback) handlers.delete(name); },
    dispatch(name) { handlers.get(name)?.(); },
  };
  const requests = [];
  const beacons = [];
  const telemetry = createTelemetry({
    endpoint: 'https://worker.example.workers.dev/',
    sessionId,
    fetcher: (...args) => { requests.push(args); return Promise.resolve({ ok: true }); },
    sendBeacon: (url, body) => { beacons.push({ url, body }); return true; },
  });
  const detach = attachPageLifecycle(telemetry, page);

  page.dispatch('pageshow');
  await Promise.resolve();
  assert.equal(JSON.parse(requests[0][1].body).event, 'game_opened');
  assert.equal(JSON.parse(requests[0][1].body).sessionId, sessionId);
  page.dispatch('pagehide');
  page.dispatch('beforeunload');
  page.dispatch('pagehide');
  assert.equal(beacons.length, 1);
  assert.equal(beacons[0].url, 'https://worker.example.workers.dev/');
  assert.equal(beacons[0].body.type, 'text/plain');
  const closePayload = JSON.parse(await beacons[0].body.text());
  assert.deepEqual(closePayload, { ...payload('game_closed', {}), timestamp: closePayload.timestamp });
  assert.ok(Number.isFinite(Date.parse(closePayload.timestamp)));

  page.dispatch('pageshow');
  await Promise.resolve();
  page.dispatch('beforeunload');
  assert.equal(beacons.length, 2, 'a restored page can report its later close once');
  detach();
  assert.equal(handlers.size, 0);
});

test('page dismissal finalizes an unfinished investigation before closing, but bfcache hides do not', () => {
  const handlers = new Map();
  const order = [];
  let closed = false;
  const page = {
    addEventListener(name, callback) { handlers.set(name, callback); },
    removeEventListener() {},
  };
  attachPageLifecycle({ open() { closed = false; }, close() { if (!closed) order.push('game_closed'); closed = true; } }, page,
    () => order.push('investigation_ended'));
  handlers.get('pagehide')({ persisted: true });
  assert.deepEqual(order, ['game_closed']);
  handlers.get('pageshow')();
  handlers.get('pagehide')({ persisted: false });
  assert.deepEqual(order, ['game_closed', 'investigation_ended', 'game_closed']);
});

test('close falls back to a keepalive fetch when the browser cannot queue a beacon', async () => {
  const requests = [];
  const telemetry = createTelemetry({
    endpoint: 'https://worker.example.workers.dev/',
    sessionId,
    sendBeacon: () => false,
    fetcher: (...args) => { requests.push(args); return Promise.resolve({ ok: true }); },
  });
  telemetry.close();
  telemetry.close();
  assert.equal(requests.length, 1);
  assert.equal(requests[0][1].keepalive, true);
  const closePayload = JSON.parse(requests[0][1].body);
  assert.deepEqual(closePayload, { ...payload('game_closed', {}), timestamp: closePayload.timestamp });
  assert.ok(Number.isFinite(Date.parse(closePayload.timestamp)));
});

test('Worker validates events and forwards only fixed allowlisted messages to the matching secret', async (context) => {
  const originalFetch = globalThis.fetch;
  const deliveries = [];
  globalThis.fetch = async (url, init) => {
    deliveries.push({ url, message: JSON.parse(init.body) });
    return new Response(null, { status: 204 });
  };
  context.after(() => { globalThis.fetch = originalFetch; });
  const send = (event, data, origin = 'https://raph0214.github.io') => handleRequest(new Request('https://worker.example.workers.dev/', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': clientIp },
    body: JSON.stringify(payload(event, data)),
  }), env);

  assert.equal((await send('game_opened', {})).status, 202);
  assert.equal((await send('investigation_started', { targetTrack: 'Librarianship' })).status, 202);
  assert.equal((await send('investigation_ended', {
    targetTrack: 'Finance', durationSeconds: 272,
  })).status, 202);
  assert.equal((await send('journal_updated', journalData({
    targetTrack: 'Librarianship', selectedTrack: 'Finance', trackStatuses: trackStatuses('Finance', ['Legal Information']),
    directItem: { section: 'tracks', name: 'Finance' }, changedTracks: ['Finance', 'Legal Information'],
  }))).status, 202);
  assert.equal((await send('investigation_completed', {
    result: 'incorrect', selectedTrack: 'Finance', targetTrack: 'Librarianship', evidenceStatuses,
    trackStatuses: trackStatuses('Finance'), durationSeconds: 272,
  })).status, 202);
  assert.equal((await send('runtime_failure', { source: 'render_loop', errorName: 'RuntimeError' })).status, 202);
  assert.equal((await send('runtime_failure', { source: 'dialogue_transition', errorName: 'TypeError' })).status, 202);
  assert.deepEqual(deliveries.map(({ url }) => url), [
    env.GAMEPLAY_DISCORD_WEBHOOK, env.GAMEPLAY_DISCORD_WEBHOOK,
    env.GAMEPLAY_DISCORD_WEBHOOK, env.GAMEPLAY_DISCORD_WEBHOOK,
    env.GAMEPLAY_DISCORD_WEBHOOK,
    env.TECHNICAL_DISCORD_WEBHOOK, env.TECHNICAL_DISCORD_WEBHOOK,
  ]);
  assert.deepEqual(deliveries[0].message.allowed_mentions, { parse: [] });
  const [opened, , ended, journal, completion, runtime] = deliveries.map(({ message }) => message.embeds[0]);
  assert.equal(opened.title, 'Game Opened');
  assert.equal(opened.footer.text, `${shortIp} • ${shortSessionId}`);
  assert.equal(opened.fields, undefined);
  assert.equal(opened.color, sessionAccentColor(sessionId));
  assert.equal(opened.timestamp, eventTimestamp);
  assert.doesNotMatch(JSON.stringify(opened), new RegExp(clientIp));
  assert.equal(ended.fields[0].name, 'Duration');
  assert.equal(ended.fields[0].value, '4m 32s');
  assert.equal(ended.timestamp, eventTimestamp);
  assert.equal(ended.fields[1].name, 'Target Track');
  assert.equal(ended.fields[1].value, 'Finance');
  assert.deepEqual(ended.fields, [
    { name: 'Duration', value: '4m 32s' },
    { name: 'Target Track', value: 'Finance' },
  ]);
  assert.equal(journal.title, 'Journal Updated');
  assert.deepEqual(journal.fields.slice(0, 2), [
    { name: 'Result', value: 'Ongoing', inline: true },
    { name: 'Duration', value: '1m 14s', inline: true },
  ]);
  assert.deepEqual(journal.fields.map(({ name }) => name), ['Result', 'Duration', 'Target Track', 'Evidence', 'Tracks']);
  assert.equal(journal.fields[2].value, 'Librarianship');
  assert.equal(journal.fields[3].inline, true);
  assert.equal(journal.fields[4].inline, true);
  assert.match(journal.fields[4].value, /✅ Finance\*\*/);
  assert.match(journal.fields[4].value, /❌ Legal Information\*/);
  assert.equal(completion.title, 'Investigation Completed');
  assert.equal(completion.fields[0].value, ':x: Incorrect');
  assert.equal(completion.fields[1].value, '4m 32s');
  assert.equal(runtime.title, 'Runtime Failure');
  assert.equal(runtime.color, sessionAccentColor(sessionId));
  assert.equal(runtime.timestamp, eventTimestamp);
  assert.equal(runtime.footer.text, `${shortIp} • ${shortSessionId}`);
  assert.equal(deliveries[6].message.embeds[0].fields[1].value, 'dialogue_transition');
  assert.equal(JSON.stringify(opened).includes(clientIp), false);
  assert.doesNotMatch(JSON.stringify(ended.fields), new RegExp(clientIp));
  assert.doesNotMatch(JSON.stringify(runtime.fields), new RegExp(clientIp));
  assert.equal(ended.footer.text, `${shortIp} • ${shortSessionId}`);
  assert.equal(journal.footer.text, `${shortIp} • ${shortSessionId}`);
  for (const { message } of deliveries) {
    const [embed] = message.embeds;
    assert.equal(embed.footer.text, `${shortIp} • ${shortSessionId}`);
    const { footer, ...eventContent } = embed;
    assert.doesNotMatch(JSON.stringify(eventContent), new RegExp(sessionId));
    assert.doesNotMatch(JSON.stringify(eventContent), new RegExp(clientIp));
    if (embed.title !== 'Journal Updated') assert.equal(footer.text.includes('*'), false);
  }
  assert.doesNotMatch(JSON.stringify(deliveries), /personal|email|arbitrary/i);
});

test('Worker accepts the beacon content type and formats game_closed as a gameplay embed', async (context) => {
  const originalFetch = globalThis.fetch;
  const deliveries = [];
  globalThis.fetch = async (_url, init) => {
    deliveries.push(JSON.parse(init.body));
    return new Response(null, { status: 204 });
  };
  context.after(() => { globalThis.fetch = originalFetch; });
  const closePayload = JSON.stringify(payload('game_closed', {}));
  const response = await handleRequest(new Request('https://worker.example.workers.dev/', {
    method: 'POST',
    headers: {
      Origin: 'https://raph0214.github.io',
      'Content-Type': 'text/plain;charset=UTF-8',
      'CF-Connecting-IP': clientIp,
    },
    body: closePayload,
  }), env);
  assert.equal(response.status, 202);
  assert.equal(deliveries[0].embeds[0].title, 'Game Closed');
  assert.equal(deliveries[0].embeds[0].footer.text, `${shortIp} • ${shortSessionId}`);
  assert.equal(deliveries[0].embeds[0].timestamp, eventTimestamp);
  assert.equal(deliveries[0].embeds[0].fields, undefined);
  assert.doesNotMatch(await response.text(), /203\.0\.113/);
});

test('Worker rejects malformed opening and closing payloads while accepting exact lifecycle data', async (context) => {
  const originalFetch = globalThis.fetch;
  const deliveries = [];
  globalThis.fetch = async (_url, init) => {
    deliveries.push(JSON.parse(init.body));
    return new Response(null, { status: 204 });
  };
  context.after(() => { globalThis.fetch = originalFetch; });
  const send = (event, data) => handleRequest(new Request('https://worker.example.workers.dev/', {
    method: 'POST',
    headers: { Origin: 'https://raph0214.github.io', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
    body: JSON.stringify(payload(event, data)),
  }), env);
  assert.equal((await send('game_opened', {})).status, 202);
  assert.equal((await send('game_closed', {})).status, 202);
  for (const obsolete of ['target_track_generated', 'evidence_confirmed', 'evidence_eliminated', 'track_selected', 'answer_correct', 'answer_incorrect', 'investigation_restarted']) {
    assert.equal((await send(obsolete, {})).status, 400);
  }
  assert.equal((await send('game_opened', { source: 'extra' })).status, 400);
  assert.equal((await send('game_closed', null)).status, 400);
  assert.deepEqual(deliveries.map(({ embeds }) => embeds[0].title), ['Game Opened', 'Game Closed']);
});

test('allowed CORS preflight returns 204 with CORS headers and no response body', async () => {
  const response = await handleRequest(new Request('https://worker.example.workers.dev/', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://raph0214.github.io',
      'Access-Control-Request-Method': 'POST',
    },
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://raph0214.github.io');
  assert.equal(response.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS');
  assert.equal(response.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
  assert.equal(response.headers.get('Access-Control-Max-Age'), '600');
  assert.equal(await response.text(), '');
});

test('Worker rejects unknown fields, invalid values, oversized bodies, and unapproved origins', async () => {
  const request = (payload, origin = 'https://raph0214.github.io') => new Request('https://worker.example.workers.dev/', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' }, body: payload,
  });
  const valid = payload('investigation_started', { targetTrack: 'Finance' });
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, name: 'private' })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, clientIp })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, event: 'arbitrary_discord_content' })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, event: 'game_closed', data: { extra: true } })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify(payload('journal_updated', journalData({
    changedTracks: ['Not a track'],
  })))), env)).status, 400);
  for (const obsolete of ['evidence_updated', 'track_selection_updated']) {
    assert.equal((await handleRequest(request(JSON.stringify(payload(obsolete, {}))), env)).status, 400);
  }
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, timestamp: 'not-a-timestamp' })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify(valid), 'https://evil.example'), env)).status, 403);
  assert.equal((await handleRequest(request('x'.repeat(4097)), env)).status, 400);
});

test('Worker validates completion result vocabulary against selected and target tracks', async () => {
  const completionPayload = {
    ...payload('investigation_completed', {
      result: 'correct', selectedTrack: 'Librarianship', targetTrack: 'Librarianship', evidenceStatuses,
      trackStatuses: trackStatuses('Librarianship'), durationSeconds: 3,
    }),
  };
  const request = () => new Request('https://worker.example.workers.dev/', {
    method: 'POST', headers: { Origin: 'https://raph0214.github.io', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
    body: JSON.stringify(completionPayload),
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 204 });
  try {
    assert.equal((await handleRequest(request(), env)).status, 202);
    completionPayload.data.result = 'success';
    assert.equal((await handleRequest(request(), env)).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Worker delivery failures never return webhook secret values', async (context) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('upstream unavailable'); };
  context.after(() => { globalThis.fetch = originalFetch; });
  const response = await handleRequest(new Request('https://worker.example.workers.dev/', {
    method: 'POST', headers: { Origin: 'https://raph0214.github.io', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
    body: JSON.stringify(payload('investigation_started', { targetTrack: 'Finance' })),
  }), env);
  const body = await response.text();
  assert.equal(response.status, 502);
  assert.doesNotMatch(body, /gameplay-secret-token|technical-secret-token|upstream unavailable/);
});

test('Worker applies the 60-per-60-second binding using CF-Connecting-IP and returns generic 429 responses', async (context) => {
  const originalFetch = globalThis.fetch;
  let forwarded = 0;
  const discordBodies = [];
  const keys = [];
  let requests = 0;
  globalThis.fetch = async (_url, init) => {
    forwarded++;
    discordBodies.push(init.body);
    return new Response(null, { status: 204 });
  };
  context.after(() => { globalThis.fetch = originalFetch; });
  const limitedEnv = {
    ...env,
    LOG_RATE_LIMITER: {
      async limit({ key }) {
        keys.push(key);
        requests++;
        return { success: requests <= 60 };
      },
    },
  };
  const send = (includeIp = true) => handleRequest(new Request('https://worker.example.workers.dev/', {
    method: 'POST',
    headers: {
      Origin: 'https://raph0214.github.io', 'Content-Type': 'application/json',
      ...(includeIp ? { 'CF-Connecting-IP': '203.0.113.27' } : {}),
    },
    body: JSON.stringify(payload('investigation_started', { targetTrack: 'Finance' })),
  }), limitedEnv);

  for (let index = 0; index < 60; index++) assert.equal((await send()).status, 202);
  const limited = await send();
  const body = await limited.text();
  assert.equal(limited.status, 429);
  assert.deepEqual(JSON.parse(body), { error: 'Request limit exceeded.' });
  assert.equal(forwarded, 60);
  assert.equal(keys.length, 61);
  assert.ok(keys.every((key) => key === '203.0.113.27'));
  assert.doesNotMatch(body, /203\.0\.113\.27|secret/i);
  assert.ok(discordBodies.every((message) => {
    const embed = JSON.parse(message).embeds[0];
    return embed.footer.text === '203.0.xxx.xxx • ' + shortSessionId
      && !JSON.stringify(embed.fields ?? []).includes('203.0.113.27');
  }));

  const missingIp = await send(false);
  assert.equal(missingIp.status, 503);
  assert.equal(forwarded, 60);
  assert.equal(keys.length, 61);
});

test('Worker rejects malformed client IP metadata without returning or forwarding it', async (context) => {
  const originalFetch = globalThis.fetch;
  let forwarded = 0;
  globalThis.fetch = async () => { forwarded++; return new Response(null, { status: 204 }); };
  context.after(() => { globalThis.fetch = originalFetch; });
  const request = new Request('https://worker.example.workers.dev/', {
    method: 'POST',
    headers: {
      Origin: 'https://raph0214.github.io', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10-injected',
    },
    body: JSON.stringify(payload('game_opened', {})),
  });
  const response = await handleRequest(request, env);
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /203\.0\.113|injected/);
  assert.equal(forwarded, 0);
});
