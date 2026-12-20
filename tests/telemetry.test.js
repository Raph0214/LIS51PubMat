import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTelemetry } from '../src/telemetry/client.js';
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

  assert.equal((await send('investigation_started', {})).status, 202);
  assert.equal((await send('evidence_confirmed', { clue: 'Ledger' })).status, 202);
  assert.equal((await send('runtime_failure', { source: 'render_loop', errorName: 'RuntimeError' })).status, 202);
  assert.deepEqual(deliveries.map(({ url }) => url), [
    env.GAMEPLAY_DISCORD_WEBHOOK, env.GAMEPLAY_DISCORD_WEBHOOK, env.TECHNICAL_DISCORD_WEBHOOK,
  ]);
  assert.deepEqual(deliveries[0].message.allowed_mentions, { parse: [] });
  assert.match(deliveries[1].message.content, /Evidence confirmed.*Ledger/);
  assert.match(deliveries[2].message.content, /Runtime failure.*RuntimeError/);
  assert.doesNotMatch(JSON.stringify(deliveries), /personal|email|arbitrary/i);
});

test('Worker rejects unknown fields, invalid values, oversized bodies, and unapproved origins', async () => {
  const request = (payload, origin = 'https://raph0214.github.io') => new Request('https://worker.example.workers.dev/', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' }, body: payload,
  });
  const valid = { sessionId, event: 'investigation_started', data: {} };
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, name: 'private' })), env)).status, 400);
  assert.equal((await handleRequest(request(JSON.stringify({ ...valid, event: 'arbitrary_discord_content' })), env)).status, 400);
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
