// Local Chrome smoke test and resource sampling. Starts an isolated Vite server.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const chrome = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
const measureOnly = process.argv.includes('--measure');
const visualOnly = process.argv.includes('--visual');
if (!chrome) throw new Error('Set CHROME_PATH to a Chromium executable.');
const profile = await mkdtemp(join(tmpdir(), 'lis-chrome-'));
const artifacts = await mkdtemp(join(tmpdir(), 'lis-browser-'));
const vite = spawn(process.execPath, [
  '--input-type=module', '-e',
  "import { createServer } from 'vite'; const server = await createServer({ server: { host: '127.0.0.1', port: 5207, strictPort: true, hmr: false } }); await server.listen();",
], { stdio: 'ignore' });
const gameUrl = process.env.GAME_URL || 'http://127.0.0.1:5207';
const browser = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-webgl',
  '--disable-background-timer-throttling', '--no-first-run', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
let browserLog = '';
browser.stderr.on('data', (chunk) => { browserLog = (browserLog + chunk).slice(-4000); });
browser.on('error', (error) => { browserLog += String(error); });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket;
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    try { port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; }
    catch { await sleep(200); }
  }
  if (!port) throw new Error('Chrome did not start (exit ' + browser.exitCode + '): ' + browserLog);
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id;
    const timer = setTimeout(() => {
      pending.delete(key);
      reject(new Error('Chrome timed out: ' + method));
    }, 90000);
    pending.set(key, { resolve, reject, timer });
    socket.send(JSON.stringify({ id: key, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ': ' + result.exceptionDetails.exception?.description);
    return result.result.value;
  };
  const wait = async (expression, timeout = 180000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await evaluate(expression)) return;
      await sleep(250);
    }
    throw new Error('Timed out: ' + expression + ' at ' + await evaluate('location.href + " " + document.body?.innerText?.slice(0, 500)'));
  };
  const click = (selector) => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const key = async (key, code, number) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: number });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: number });
  };
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, ...extra });
  const screenshot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(artifacts, name + '.png'), Buffer.from(data, 'base64'));
  };
  const sample = async (name) => {
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    await send('HeapProfiler.collectGarbage');
    const dom = await send('Memory.getDOMCounters');
    const metrics = await send('Performance.getMetrics');
    console.log(JSON.stringify({ name, ...await evaluate('officeProfile.snapshot()'), dom,
      heap: metrics.metrics.find((entry) => entry.name === 'JSHeapUsedSize')?.value }));
  };
  await send('Page.enable');
  await send('Performance.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: measureOnly ? 800 : 1280, height: measureOnly ? 500 : 800, deviceScaleFactor: 1, mobile: false,
  });
  let serverReady = false;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(gameUrl, { signal: AbortSignal.timeout(1000) })).ok) { serverReady = true; break; } }
    catch { /* Vite is starting. */ }
    await sleep(200);
  }
  if (!serverReady) throw new Error('Vite did not start (exit ' + vite.exitCode + ').');
  await send('Page.navigate', { url: gameUrl + '/?profile=1' });
  await wait("document.body?.classList.contains('scene-ready')");
  assert.equal(await evaluate('document.activeElement.tagName'), 'BODY');
  console.log('Menu ready');
  if (!measureOnly) await screenshot('01-menu');
  await sample('menu');
  await click('#play-game');
  await wait("document.querySelector('#narrative-ui').open");
  if (!measureOnly) await screenshot('02-dialogue');
  await click('#narrative-skip');
  await wait("officeProfile.snapshot().phase === 'investigation'");
  if (!measureOnly) await screenshot('03-office');
  const inspect = async () => {
    const points = await evaluate('officeProfile.targets()');
    assert.ok(points.length, 'No visible prop centers');
    const { x, y } = points[0];
    const [px, py] = await evaluate('[innerWidth,innerHeight]').then(([w, h]) => [(x + 1) * w / 2, (1 - y) * h / 2]);
    await mouse('mouseMoved', px, py);
    await mouse('mousePressed', px, py, { button: 'left', clickCount: 1 });
    await mouse('mouseReleased', px, py, { button: 'left', clickCount: 1 });
    await wait('officeProfile.snapshot().inspecting');
  };
  await inspect();
  if (!measureOnly) await screenshot('04-inspection');
  await key('j', 'KeyJ', 74);
  await wait("document.querySelector('#journal-ui').open");
  assert.equal(await evaluate('officeProfile.snapshot().inspecting'), false);
  if (!measureOnly) await screenshot('05-journal');
  await key('j', 'KeyJ', 74);
  await key('Escape', 'Escape', 27);
  await wait("!document.querySelector('#pause-menu').hidden");
  if (!measureOnly) await screenshot('06-pause');
  await key('Escape', 'Escape', 27);
  await sample('after first inspection and menus');
  const initialCamera = await evaluate('officeProfile.snapshot().camera');
  await mouse('mousePressed', 400, 80, { button: 'left', buttons: 1, clickCount: 1 });
  await mouse('mouseMoved', 480, 110, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', 480, 110, { button: 'left', clickCount: 1 });
  assert.notDeepEqual(await evaluate('officeProfile.snapshot().camera'), initialCamera);
  for (let cycle = 0; cycle < (visualOnly ? 1 : 3); cycle++) {
    await inspect();
    await click('#close-inspection');
    await key('j', 'KeyJ', 74);
    await key('j', 'KeyJ', 74);
    await key('Escape', 'Escape', 27);
    await click('[data-action="restart"]');
    await click('[data-action="confirm"]');
    await wait("document.querySelector('#pause-menu').hidden");
    assert.deepEqual(await evaluate('officeProfile.snapshot().camera'), initialCamera);
    await sample('restart ' + (cycle + 1));
  }
  for (let cycle = 4; !visualOnly && cycle <= 12; cycle++) {
    await key('Escape', 'Escape', 27);
    await click('[data-action="restart"]');
    await click('[data-action="confirm"]');
    await sample('restart ' + cycle);
  }
  if (measureOnly) {
    console.log('Resource sampling complete.');
  } else {
  for (let attempt = 0; attempt < 8; attempt++) {
    await key('j', 'KeyJ', 74);
    await click('#journal-tracks button:not(:disabled)');
    await click('#submit-answer');
    await wait("document.querySelector('#narrative-ui').open");
    if (await evaluate("document.querySelector('#narrative-ui').dataset.view === 'failure'")) break;
    await click('#narrative-skip');
    await click('#narrative-next');
    await click('#play-game');
    await click('#narrative-skip');
  }
  assert.equal(await evaluate("document.querySelector('#narrative-ui').dataset.view"), 'failure');
  await screenshot('07-failure');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await screenshot('08-mobile-failure');
  await click('#narrative-retry');
  await click('#journal-open');
  await screenshot('09-mobile-journal');
  await click('#journal-close');
  await click('#pause-open');
  await screenshot('10-mobile-pause');
  console.log('Screenshots: ' + artifacts);
  }
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' }));
    await sleep(1000);
  }
  socket?.close();
  browser.kill();
  vite.kill();
  await sleep(500);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
