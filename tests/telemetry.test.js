import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { attachPageLifecycle, createTelemetry } from '../src/telemetry/client.js';
import { handleRequest } from '../worker/src/index.js';

const sessionId = '8ef82163-0b6e-4c21-9c20-6b005be12831';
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
  assert.deepEqual(JSON.parse(request.body), {
    sessionId: telemetry.sessionId, event: 'investigation_started', data: {},
  });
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
  assert.deepEqual(JSON.parse(await beacons[0].body.text()), { sessionId, event: 'game_closed', data: {} });

  page.dispatch('pageshow');
  await Promise.resolve();
  page.dispatch('beforeunload');
  assert.equal(beacons.length, 2, 'a restored page can report its later close once');
  detach();
  assert.equal(handlers.size, 0);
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
  assert.deepEqual(JSON.parse(requests[0][1].body), { sessionId, event: 'game_closed', data: {} });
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
    body: JSON.stringify({ sessionId, event, data }),
  }), env);

  assert.equal((await send('game_opened', {})).status, 202);
  assert.equal((await send('investigation_started', {})).status, 202);
  assert.equal((await send('evidence_confirmed', { clue: 'Ledger' })).status, 202);
  assert.equal((await send('runtime_failure', { source: 'render_loop', errorName: 'RuntimeError' })).status, 202);
  assert.equal((await send('runtime_failure', { source: 'dialogue_transition', errorName: 'TypeError' })).status, 202);
  assert.deepEqual(deliveries.map(({ url }) => url), [
    env.GAMEPLAY_DISCORD_WEBHOOK, env.GAMEPLAY_DISCORD_WEBHOOK,
    env.GAMEPLAY_DISCORD_WEBHOOK, env.TECHNICAL_DISCORD_WEBHOOK, env.TECHNICAL_DISCORD_WEBHOOK,
  ]);
  assert.deepEqual(deliveries[0].message.allowed_mentions, { parse: [] });
  const [opened, , confirmed, runtime] = deliveries.map(({ message }) => message.embeds[0]);
  assert.equal(opened.title, 'Game opened');
  assert.equal(opened.color, 0x827249);
  assert.ok(Number.isFinite(Date.parse(opened.timestamp)));
  assert.equal(confirmed.title, 'Evidence confirmed');
  assert.deepEqual(confirmed.fields, [{ name: 'Clue', value: 'Ledger', inline: true }]);
  assert.equal(runtime.title, 'Runtime failure');
  assert.equal(runtime.color, 0x9b4f4f);
  assert.deepEqual(runtime.fields, [
    { name: 'Error type', value: 'RuntimeError', inline: true },
    { name: 'Source', value: 'render_loop', inline: true },
  ]);
  assert.equal(deliveries[4].message.embeds[0].fields[1].value, 'dialogue_transition');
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
  const payload = JSON.stringify({ sessionId, event: 'game_closed', data: {} });
  const response = await handleRequest(new Request('https://worker.example.workers.dev/', {
    method: 'POST',
    headers: {
      Origin: 'https://raph0214.github.io',
      'Content-Type': 'text/plain;charset=UTF-8',
      'CF-Connecting-IP': '203.0.113.10',
    },
    body: payload,
  }), env);
  assert.equal(response.status, 202);
  assert.equal(deliveries[0].embeds[0].title, 'Game closed');
  assert.equal(deliveries[0].embeds[0].footer.text, `Session ${sessionId.slice(0, 8)}`);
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
    body: JSON.stringify({ sessionId, event, data }),
  }), env);
  assert.equal((await send('game_opened', {})).status, 202);
  assert.equal((await send('game_closed', {})).status, 202);
  assert.equal((await send('game_opened', { source: 'extra' })).status, 400);
  assert.equal((await send('game_closed', null)).status, 400);
  assert.deepEqual(deliveries.map(({ embeds }) => embeds[0].title), ['Game opened', 'Game closed']);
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
  const valid = { sessionId, event: 'investigation_started', data: {} };
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, name: 'private' })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, event: 'arbitrary_discord_content' })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, event: 'game_closed', data: { extra: true } })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify(valid), 'https://evil.example'), env)).status, 403);
  assert.equal((await handleRequest(request('x'.repeat(4097)), env)).status, 400);
});

test('Worker validates completion result vocabulary against selected and target tracks', async () => {
  const payload = {
    sessionId, event: 'investigation_completed',
    data: { result: 'correct', selectedTrack: 'Librarianship', targetTrack: 'Librarianship' },
  };
  const request = () => new Request('https://worker.example.workers.dev/', {
    method: 'POST', headers: { Origin: 'https://raph0214.github.io', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
    body: JSON.stringify(payload),
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 204 });
  try {
    assert.equal((await handleRequest(request(), env)).status, 202);
    payload.data.result = 'success';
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
    body: JSON.stringify({ sessionId, event: 'investigation_started', data: {} }),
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
    body: JSON.stringify({ sessionId, event: 'investigation_started', data: {} }),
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
