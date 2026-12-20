import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { attachPageLifecycle, createTelemetry } from '../src/telemetry/client.js';
import { discordEmbed, handleRequest, sessionAccentColor } from '../worker/src/index.js';

const sessionId = '8ef82163-0b6e-4c21-9c20-6b005be12831';
const eventTimestamp = '2026-12-21T02:00:00.000Z';
const secondSessionId = '20b29228-9f7b-4dd4-b180-3c0c828f9b81';
const evidenceStatuses = {
  Ledger: 'confirmed',
  'Audit Trail': 'eliminated',
  'Statistical Report': 'unmarked',
  'Membership Agreement': 'confirmed',
  'Preservation Sleeve': 'unmarked',
};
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
  await Promise.resolve();
  assert.equal(calls, 1);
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
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0][1].body, /private-looking/);
  time += 60_000;
  assert.equal(telemetry.emitTechnical('unhandled_rejection', data, error), true);
  await Promise.resolve();
  assert.equal(calls.length, 2);
});

test('session accent colors are deterministic, shared by a session, and usually distinct', () => {
  assert.equal(sessionAccentColor(sessionId), sessionAccentColor(sessionId));
  assert.notEqual(sessionAccentColor(sessionId), sessionAccentColor(secondSessionId));
  const color = sessionAccentColor(sessionId);
  assert.ok(color >= 0x000000 && color <= 0xffffff);
});

test('approved embeds use session accents, inline session IDs, event timestamps and gameplay layouts', () => {
  const opened = discordEmbed(payload('game_opened', {}));
  assert.equal(opened.title, 'Game Opened');
  assert.deepEqual(opened.fields, [{ name: 'Session ID', value: `\`${sessionId}\``, inline: true }]);
  assert.equal(opened.timestamp, eventTimestamp);
  assert.equal(opened.color, sessionAccentColor(sessionId));
  assert.deepEqual(discordEmbed(payload('game_closed', {})).fields, opened.fields);

  const started = discordEmbed(payload('investigation_started', { targetTrack: 'Archiving' }));
  assert.deepEqual(started.fields, [
    { name: 'Target Track', value: 'Archiving' },
    { name: 'Session ID', value: `\`${sessionId}\``, inline: true },
  ]);

  const confirmed = discordEmbed(payload('evidence_updated', {
    clue: 'Ledger', targetTrack: 'Finance', status: 'confirmed', evidenceStatuses,
  }));
  assert.equal(confirmed.title, 'Evidence Updated');
  assert.equal(confirmed.fields[0].name, 'Target Track');
  assert.equal(confirmed.fields[1].name, 'Evidence');
  assert.equal(confirmed.fields[1].inline, true);
  assert.match(confirmed.fields[1].value, /^```ansi\n/);
  assert.ok(confirmed.fields[1].value.includes('\u001b[2;32m✅ Ledger — Confirmed\u001b[0m'));
  assert.ok(confirmed.fields[1].value.includes('\u001b[2;31m❌ Audit Trail — Crossed Off\u001b[0m'));
  assert.match(confirmed.fields[1].value, /▫️ Statistical Report — Unmarked/);
  assert.equal(confirmed.fields[2].name, 'Track Selected');
  assert.equal(confirmed.fields[2].value.split('\n')[0], '---');
  assert.equal(confirmed.fields[2].value.split('\n').slice(1).every((line) => line === '\u200b'), true);

  const selected = discordEmbed(payload('track_selection_updated', {
    selectedTrack: 'Finance', targetTrack: 'Finance', evidenceStatuses,
  }));
  assert.equal(selected.fields[1].value, confirmed.fields[1].value);
  assert.equal(selected.fields[2].value.split('\n')[0], 'Finance');
  assert.equal((selected.fields[2].value.match(/Finance/g) ?? []).length, 1);
  assert.equal(selected.fields[2].value.split('\n').slice(1).every((line) => line === '\u200b'), true);

  const unselected = discordEmbed(payload('track_selection_updated', {
    selectedTrack: null, targetTrack: 'Finance', evidenceStatuses,
  }));
  assert.equal(unselected.fields[2].value.split('\n')[0], 'None');
  assert.equal((unselected.fields[2].value.match(/None/g) ?? []).length, 1);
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
    const field = discordEmbed(payload('track_selection_updated', {
      selectedTrack: 'Finance', targetTrack: 'Finance', evidenceStatuses: statuses,
    })).fields[1];
    const markers = { confirmed: '✅', eliminated: '❌', unmarked: '▫️' };
    const labels = { confirmed: 'Confirmed', eliminated: 'Crossed Off', unmarked: 'Unmarked' };
    const lines = names.map((name) => {
      const line = `${markers[statuses[name]]} ${name} — ${labels[statuses[name]]}`;
      return statuses[name] === 'confirmed' ? `\u001b[2;32m${line}\u001b[0m`
        : statuses[name] === 'eliminated' ? `\u001b[2;31m${line}\u001b[0m` : line;
    });
    assert.equal(field.value, `\`\`\`ansi\n${lines.join('\n')}\n\`\`\``);
  }
});

test('completion results keep green and red indicators independent of the session accent', () => {
  const correct = discordEmbed(payload('investigation_completed', {
    result: 'correct', selectedTrack: 'Finance', targetTrack: 'Finance', evidenceStatuses, durationSeconds: 272,
  }));
  const incorrect = discordEmbed(payload('investigation_completed', {
    result: 'incorrect', selectedTrack: 'Archiving', targetTrack: 'Finance', evidenceStatuses, durationSeconds: 272,
  }, secondSessionId));
  assert.equal(correct.fields[0].name, 'Result');
  assert.equal(correct.fields[0].value, ':white_check_mark: Correct');
  assert.equal(correct.fields[0].inline, true);
  assert.equal(correct.fields[1].name, 'Duration');
  assert.equal(correct.fields[1].value, '4m 32s');
  assert.equal(correct.fields[1].inline, true);
  assert.equal(incorrect.fields[0].value, ':x: Incorrect');
  assert.equal(correct.color, sessionAccentColor(sessionId));
  assert.equal(incorrect.color, sessionAccentColor(secondSessionId));
  assert.equal(correct.fields[1].value, incorrect.fields[1].value);
  assert.equal(correct.fields[2].value, incorrect.fields[2].value);
  assert.equal(correct.fields[3].value, incorrect.fields[3].value);
  assert.equal(correct.fields[4].value.split('\n')[0], 'Finance');
  assert.equal(incorrect.fields[4].value.split('\n')[0], 'Archiving');
  assert.equal(correct.fields[4].value.split('\n').slice(1).every((line) => line === '\u200b'), true);
  assert.equal(incorrect.fields[4].value.split('\n').slice(1).every((line) => line === '\u200b'), true);
  const noSelection = discordEmbed(payload('investigation_completed', {
    result: 'incorrect', selectedTrack: null, targetTrack: 'Finance', evidenceStatuses, durationSeconds: 12,
  }));
  assert.equal(noSelection.fields[4].value.split('\n')[0], 'None');
  assert.equal((noSelection.fields[4].value.match(/None/g) ?? []).length, 1);
});

test('technical embeds share the session accent and use their event timestamp', () => {
  const technical = discordEmbed(payload('runtime_failure', {
    source: 'render_loop', errorName: 'RuntimeError',
  }));
  const gameplay = discordEmbed(payload('game_opened', {}));
  assert.equal(technical.color, gameplay.color);
  assert.equal(technical.timestamp, eventTimestamp);
  assert.equal(technical.title, 'Runtime Failure');
  assert.equal(technical.fields[2].name, 'Session ID');
  assert.equal(technical.fields[2].value, `\`${sessionId}\``);
  assert.deepEqual(technical.fields, [
    { name: 'Error Type', value: 'RuntimeError', inline: true },
    { name: 'Source', value: 'render_loop', inline: true },
    { name: 'Session ID', value: `\`${sessionId}\``, inline: true },
  ]);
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
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
    body: JSON.stringify(payload(event, data)),
  }), env);

  assert.equal((await send('game_opened', {})).status, 202);
  assert.equal((await send('investigation_started', { targetTrack: 'Librarianship' })).status, 202);
  assert.equal((await send('investigation_restarted', {})).status, 202);
  assert.equal((await send('investigation_ended', { targetTrack: 'Finance', durationSeconds: 272 })).status, 202);
  assert.equal((await send('evidence_updated', {
    clue: 'Ledger', targetTrack: 'Librarianship', status: 'confirmed', evidenceStatuses,
  })).status, 202);
  assert.equal((await send('track_selection_updated', {
    selectedTrack: null, targetTrack: 'Librarianship', evidenceStatuses,
  })).status, 202);
  assert.equal((await send('investigation_completed', {
    result: 'incorrect', selectedTrack: 'Finance', targetTrack: 'Librarianship', evidenceStatuses, durationSeconds: 272,
  })).status, 202);
  assert.equal((await send('runtime_failure', { source: 'render_loop', errorName: 'RuntimeError' })).status, 202);
  assert.equal((await send('runtime_failure', { source: 'dialogue_transition', errorName: 'TypeError' })).status, 202);
  assert.deepEqual(deliveries.map(({ url }) => url), [
    env.GAMEPLAY_DISCORD_WEBHOOK, env.GAMEPLAY_DISCORD_WEBHOOK,
    env.GAMEPLAY_DISCORD_WEBHOOK, env.GAMEPLAY_DISCORD_WEBHOOK,
    env.GAMEPLAY_DISCORD_WEBHOOK, env.GAMEPLAY_DISCORD_WEBHOOK,
    env.GAMEPLAY_DISCORD_WEBHOOK, env.TECHNICAL_DISCORD_WEBHOOK, env.TECHNICAL_DISCORD_WEBHOOK,
  ]);
  assert.deepEqual(deliveries[0].message.allowed_mentions, { parse: [] });
  const [opened, , restarted, ended, evidence, selection, completion, runtime] = deliveries.map(({ message }) => message.embeds[0]);
  assert.equal(opened.title, 'Game Opened');
  assert.equal(opened.fields[0].value, `\`${sessionId}\``);
  assert.equal(opened.color, sessionAccentColor(sessionId));
  assert.equal(opened.timestamp, eventTimestamp);
  assert.equal(restarted.title, 'Investigation Restarted');
  assert.deepEqual(ended.fields, [
    { name: 'Target Track', value: 'Finance' },
    { name: 'Duration', value: '4m 32s', inline: true },
    { name: 'Session ID', value: `\`${sessionId}\``, inline: true },
  ]);
  assert.equal(evidence.title, 'Evidence Updated');
  assert.deepEqual(evidence.fields, [
    { name: 'Target Track', value: 'Librarianship' },
    { name: 'Evidence', value: '```ansi\n\u001b[2;32m✅ Ledger — Confirmed\u001b[0m\n\u001b[2;31m❌ Audit Trail — Crossed Off\u001b[0m\n▫️ Statistical Report — Unmarked\n\u001b[2;32m✅ Membership Agreement — Confirmed\u001b[0m\n▫️ Preservation Sleeve — Unmarked\n```', inline: true },
    { name: 'Track Selected', value: '---\n\u200b\n\u200b\n\u200b\n\u200b', inline: true },
    { name: 'Session ID', value: `\`${sessionId}\``, inline: true },
  ]);
  assert.equal(selection.title, 'Track Selection Updated');
  assert.equal(selection.fields[2].value.split('\n')[0], 'None');
  assert.equal(completion.title, 'Investigation Completed');
  assert.equal(completion.fields[0].value, ':x: Incorrect');
  assert.equal(completion.fields[1].value, '4m 32s');
  assert.equal(runtime.title, 'Runtime Failure');
  assert.equal(runtime.color, sessionAccentColor(sessionId));
  assert.equal(runtime.timestamp, eventTimestamp);
  assert.equal(runtime.fields[2].value, `\`${sessionId}\``);
  assert.equal(deliveries[8].message.embeds[0].fields[1].value, 'dialogue_transition');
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
      'CF-Connecting-IP': '203.0.113.10',
    },
    body: closePayload,
  }), env);
  assert.equal(response.status, 202);
  assert.equal(deliveries[0].embeds[0].title, 'Game Closed');
  assert.equal(deliveries[0].embeds[0].fields[0].value, `\`${sessionId}\``);
  assert.equal(deliveries[0].embeds[0].timestamp, eventTimestamp);
  assert.equal(deliveries[0].embeds[0].fields.length, 1);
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
  for (const obsolete of ['target_track_generated', 'evidence_confirmed', 'evidence_eliminated', 'track_selected', 'answer_correct', 'answer_incorrect']) {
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
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, event: 'arbitrary_discord_content' })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, event: 'game_closed', data: { extra: true } })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify(payload('evidence_updated', {
    clue: 'Ledger', targetTrack: 'Finance', status: 'confirmed',
    evidenceStatuses: { ...evidenceStatuses, Ledger: 'eliminated' },
  }))), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, timestamp: 'not-a-timestamp' })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify(valid), 'https://evil.example'), env)).status, 403);
  assert.equal((await handleRequest(request('x'.repeat(4097)), env)).status, 400);
});

test('Worker validates completion result vocabulary against selected and target tracks', async () => {
  const completionPayload = {
    ...payload('investigation_completed', {
      result: 'correct', selectedTrack: 'Librarianship', targetTrack: 'Librarianship', evidenceStatuses, durationSeconds: 3,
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
  assert.ok(discordBodies.every((message) => !message.includes('203.0.113.27')));

  const missingIp = await send(false);
  assert.equal(missingIp.status, 503);
  assert.equal(forwarded, 60);
  assert.equal(keys.length, 61);
});
