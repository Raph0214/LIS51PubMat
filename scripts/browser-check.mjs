// Local Chrome smoke test and resource sampling. Starts an isolated Vite server.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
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
const refinements = process.argv.includes('--refinements');
const focusedUI = process.argv.includes('--focused-ui');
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
  const wait = async (expression, timeout = 30000) => {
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
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 65 });
    await writeFile(join(artifacts, name + '.jpg'), Buffer.from(data, 'base64'));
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
  if (refinements) {
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: "document.addEventListener('DOMContentLoaded', () => { const status = document.querySelector('#status'); window.loadingCheck = status && getComputedStyle(status).backgroundColor; });",
    });
  }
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
  if (refinements) {
    await sleep(100);
    assert.equal(await evaluate('getComputedStyle(document.body).backgroundColor'), 'rgb(32, 33, 32)');
    assert.equal(await evaluate("getComputedStyle(document.querySelector('#status')).fontFamily"), '"EB Garamond", Georgia, serif');
    await screenshot('loading-initial');
  }
  await wait("document.body?.classList.contains('scene-ready')");
  assert.equal(await evaluate('document.activeElement.tagName'), 'BODY');
  console.log('Menu ready');
  if (focusedUI) {
    const style = (selector, property, pseudo = null) => evaluate('(() => { const s = getComputedStyle(document.querySelector('
      + JSON.stringify(selector) + '), ' + JSON.stringify(pseudo) + '); return '
      + (property.startsWith('--') ? 's.getPropertyValue(' + JSON.stringify(property) + ')' : 's[' + JSON.stringify(property) + ']')
      + '; })()');
    const rect = (selector) => evaluate('(() => { const r = document.querySelector(' + JSON.stringify(selector)
      + ').getBoundingClientRect(); return { x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height }; })()');
    const clickAt = async (selector) => {
      const r = await rect(selector);
      const x = r.x + r.width / 2;
      const y = Math.min(r.y + 12, r.bottom - 1);
      await mouse('mouseMoved', x, y);
      await mouse('mousePressed', x, y, { button: 'left', clickCount: 1 });
      await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
    };
    const settle = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const vignette = await style(':root', '--scene-vignette');
    const activeEdges = await style('#scene-treatment', 'backgroundImage');
    assert.ok(vignette.includes('radial-gradient'));
    assert.ok(activeEdges.includes('radial-gradient'));

    await click('#about-game');
    await wait("document.querySelector('#narrative-ui').open && document.querySelector('#narrative-ui').dataset.view === 'about'");
    await key('Escape', 'Escape', 27);
    await key('Escape', 'Escape', 27);
    assert.equal(await evaluate("document.querySelector('#narrative-ui').open && document.querySelector('#narrative-ui').dataset.view === 'about'"), true);
    await click('#narrative-next');
    await wait("!document.querySelector('#narrative-ui').open && !document.querySelector('#main-menu').hidden");

    await click('#play-game');
    await wait("document.querySelector('#narrative-ui').open");
    await key('Escape', 'Escape', 27);
    await key('Escape', 'Escape', 27);
    assert.equal(await evaluate("document.querySelector('#narrative-ui').open"), true);
    await wait("getComputedStyle(document.querySelector('#scene-treatment')).backdropFilter === 'blur(9px)'");
    assert.equal(await evaluate("document.querySelector('#narrative-ui').open"), true);
    assert.equal(await style('#scene-treatment', 'backgroundImage'), activeEdges);
    assert.equal(await style('#scene-treatment', 'backdropFilter'), 'blur(9px)');
    await screenshot('focused-dialogue');
    for (let i = 0; i < 4; i++) await click('#narrative-next');
    assert.equal(await evaluate("!document.querySelector('#narrative-tracks').hidden"), true);
    await click('#narrative-next');
    assert.equal(await evaluate("document.querySelector('#narrative-ui').dataset.view"), 'instructions');
    await click('#narrative-skip');
    assert.equal(await style('#scene-treatment', 'backgroundImage'), activeEdges);

    const journalButton = await rect('#journal-open');
    const hamburger = await rect('#pause-open');
    await click('#journal-open');
    assert.equal(await evaluate("document.querySelector('#journal-ui').open"), true);
    await wait("getComputedStyle(document.querySelector('#scene-treatment')).backdropFilter === 'blur(9px)'");
    assert.deepEqual(await rect('#journal-open'), journalButton);
    assert.deepEqual(await rect('#pause-open'), hamburger);
    assert.equal(await style('#pause-open', 'visibility'), 'visible');
    assert.equal(await style('#scene-treatment', 'backgroundImage'), activeEdges);
    assert.equal(await style('#scene-treatment', 'backdropFilter'), 'blur(9px)');
    const beforeJournalDrag = await evaluate('officeProfile.snapshot().camera');
    await key('e', 'KeyE', 69);
    await evaluate(`(() => {
      const canvas = document.querySelector('#office');
      const options = { bubbles: true, pointerId: 7, pointerType: 'mouse', isPrimary: true, button: 0 };
      canvas.dispatchEvent(new PointerEvent('pointerdown', { ...options, clientX: 100, clientY: 100 }));
      canvas.dispatchEvent(new PointerEvent('pointermove', { ...options, clientX: 170, clientY: 150 }));
      canvas.dispatchEvent(new PointerEvent('pointerup', { ...options, clientX: 170, clientY: 150 }));
    })()`);
    await settle();
    assert.equal(await evaluate('officeProfile.snapshot().inspecting'), false);
    assert.deepEqual(await evaluate('officeProfile.snapshot().camera'), beforeJournalDrag);
    await screenshot('focused-journal');
    await key('j', 'KeyJ', 74);
    assert.equal(await evaluate("document.querySelector('#journal-ui').open"), false);
    assert.deepEqual(await rect('#journal-open'), journalButton);

    const targets = await evaluate('officeProfile.targets()');
    assert.ok(targets.length);
    let [width, height] = await evaluate('[innerWidth, innerHeight]');
    const targetX = (targets[0].x + 1) * width / 2;
    const targetY = (1 - targets[0].y) * height / 2;
    await mouse('mouseMoved', targetX, targetY);
    await mouse('mousePressed', targetX, targetY, { button: 'left', clickCount: 1 });
    await mouse('mouseReleased', targetX, targetY, { button: 'left', clickCount: 1 });
    await wait('officeProfile.snapshot().inspecting');
    await wait("getComputedStyle(document.querySelector('#scene-treatment')).backdropFilter === 'blur(9px)'");
    assert.equal(await style('#scene-treatment', 'backgroundImage'), activeEdges);
    await screenshot('focused-inspection');
    await clickAt('#pause-open');
    await wait('!officeProfile.snapshot().inspecting');
    assert.equal(await evaluate('officeProfile.snapshot().inspecting'), false);
    assert.equal(await evaluate('officeProfile.snapshot().paused'), true);
    await wait("getComputedStyle(document.querySelector('#scene-treatment')).backdropFilter === 'blur(9px)'");
    assert.equal(await style('#scene-treatment', 'backgroundImage'), activeEdges);
    await screenshot('focused-pause');
    await key('Escape', 'Escape', 27);
    assert.equal(await evaluate('officeProfile.snapshot().paused'), false);
    await key('Escape', 'Escape', 27);
    assert.equal(await evaluate('officeProfile.snapshot().paused'), true);
    await key('Escape', 'Escape', 27);
    assert.equal(await evaluate('officeProfile.snapshot().paused'), false);

    await click('#journal-open');
    const openButton = await rect('#journal-open');
    assert.ok(Math.abs(openButton.x + openButton.width / 2 - width / 2) < 1);
    assert.equal(await style('#pause-open', 'visibility'), 'visible');
    await clickAt('#pause-open');
    assert.equal(await evaluate("document.querySelector('#journal-ui').open"), false);
    assert.equal(await evaluate('officeProfile.snapshot().paused'), true);
    await key('Escape', 'Escape', 27);
    assert.equal(await evaluate('officeProfile.snapshot().paused'), false);

    for (const [mobileWidth, mobileHeight] of [[390, 844], [844, 390]]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: mobileWidth, height: mobileHeight, deviceScaleFactor: 1, mobile: mobileWidth < 700,
      });
      await settle();
      const mobileJournalButton = await rect('#journal-open');
      const mobileHamburger = await rect('#pause-open');
      await click('#journal-open');
      const mobileButton = await rect('#journal-open');
      assert.ok(Math.abs(mobileButton.x + mobileButton.width / 2 - mobileWidth / 2) < 1);
      assert.deepEqual(mobileButton, mobileJournalButton);
      assert.deepEqual(await rect('#pause-open'), mobileHamburger);
      assert.equal(await style('#pause-open', 'visibility'), 'visible');
      assert.equal(await style('#scene-treatment', 'backgroundImage'), activeEdges);
      if (mobileWidth === 390) await screenshot('focused-journal-mobile');
      await clickAt('#pause-open');
      assert.equal(await evaluate("document.querySelector('#journal-ui').open"), false);
      assert.equal(await evaluate('officeProfile.snapshot().paused'), true);
      await key('Escape', 'Escape', 27);
      assert.equal(await evaluate('officeProfile.snapshot().paused'), false);
    }
    console.log('Focused UI browser checks passed. Screenshots: ' + artifacts);
  } else if (refinements) {
    const style = (selector, property) => evaluate('getComputedStyle(document.querySelector(' + JSON.stringify(selector) + '))[' + JSON.stringify(property) + ']');
    const rect = (selector) => evaluate('(() => { const r = document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect(); return { x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height }; })()');
    const clickAt = async (selector) => {
      const r = await rect(selector);
      const x = r.x + r.width / 2;
      const y = Math.min(r.y + 12, r.bottom - 1);
      await mouse('mouseMoved', x, y);
      await mouse('mousePressed', x, y, { button: 'left', clickCount: 1 });
      await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
    };
    const settle = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    assert.equal(await style('#play-game', 'textDecorationLine'), 'none');
    assert.equal(await style('#about-game', 'textDecorationLine'), 'none');
    assert.equal(await evaluate('window.loadingCheck'), 'rgb(32, 33, 32)');
    await click('#about-game');
    console.log('About visible');
    const origin = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim().replace(/\.git$/, '');
    console.log('Origin verified');
    assert.deepEqual(await evaluate("(() => { const a = document.querySelector('#narrative-about a'); return [a.href, a.target, document.querySelector('#narrative-about').textContent.split('Raphael Lorenzo Celis').length - 1]; })()"),
      [origin, '_blank', 2]);
    const linkCursor = await style('#narrative-about a', 'cursor');
    assert.ok(linkCursor.includes('data:image/svg+xml'));
    console.log('About link styling verified');
    const aboutLink = await rect('#narrative-about a');
    await mouse('mouseMoved', aboutLink.x + aboutLink.width / 2, aboutLink.y + aboutLink.height / 2);
    const hoverCursor = await style('#narrative-about a', 'cursor');
    assert.ok(hoverCursor.includes('data:image/svg+xml'));
    assert.notEqual(hoverCursor, linkCursor);
    console.log('Custom cursor hover verified');
    await screenshot('about');
    console.log('About screenshot captured');
    await click('#narrative-next');
    await click('#play-game');
    assert.equal(await style('#narrative-next', 'textDecorationLine'), 'underline');
    await screenshot('dialogue');
    console.log('Dialogue verified');
    const initial = await evaluate('officeProfile.snapshot().camera');
    await click('#narrative-skip');
    assert.equal(await evaluate("document.querySelector('#investigation-objective p').textContent"),
      'Examine the objects around the office, gather clues, and determine which LIS track they point to.');
    await screenshot('objective-desktop');
    console.log('Objective and camera verified');
    const desktopObjective = await rect('#investigation-objective');
    const hamburger = await rect('#pause-open');
    assert.ok(desktopObjective.y >= hamburger.bottom);
    await mouse('mousePressed', 300, 120, { button: 'left', buttons: 1, clickCount: 1 });
    await mouse('mouseMoved', 390, 155, { button: 'left', buttons: 1 });
    await mouse('mouseReleased', 390, 155, { button: 'left', clickCount: 1 });
    assert.notDeepEqual(await evaluate('officeProfile.snapshot().camera'), initial);
    await clickAt('#pause-open');
    assert.equal(await style('[data-action="resume"]', 'textDecorationLine'), 'none');
    assert.equal(await evaluate("!!document.querySelector('[data-action=controls]')"), false);
    await screenshot('pause');
    console.log('Pause menu verified');
    await click('[data-action="menu"]');
    await click('[data-action="confirm"]');
    await click('#play-game');
    await wait("document.querySelector('#narrative-ui').open");
    assert.deepEqual(await evaluate('officeProfile.snapshot().camera'), initial);
    assert.equal(await evaluate("document.querySelector('#narrative-ui').open"), true);
    await click('#narrative-skip');
    await clickAt('#journal-open');
    assert.equal(await evaluate("document.querySelector('#journal-ui').open"), true);
    assert.deepEqual(await rect('#investigation-objective'), desktopObjective);
    for (const [width, height] of [[1920, 1080], [1280, 800], [1024, 768], [390, 844], [844, 390]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
      await settle();
      const notebook = await rect('#journal-ui');
      assert.ok(Math.abs(notebook.x + notebook.width / 2 - width / 2) < 1, 'Journal is not horizontally centered.');
      const availableTop = desktopObjective.bottom + 12;
      const availableBottom = height - 16;
      assert.ok(Math.abs(notebook.y + notebook.height / 2 - (availableTop + availableBottom) / 2) < 2,
        'Journal is not centered in the unobstructed vertical area.');
      assert.ok(notebook.height > 160 && notebook.x >= 0 && notebook.right <= width);
      const journalToggle = await rect('#journal-open');
      assert.ok(Math.abs(journalToggle.x + journalToggle.width / 2 - width / 2) < 1,
        'Journal toggle should stay centered on the viewport.');
      const lastTrack = await rect('#journal-tracks .track-entry:last-child');
      assert.ok(!(journalToggle.x < lastTrack.right && journalToggle.right > lastTrack.x
        && journalToggle.y < lastTrack.bottom && journalToggle.bottom > lastTrack.y),
      'Journal toggle overlaps the last visible track entry.');
      assert.deepEqual(await rect('#investigation-objective'), desktopObjective);
      assert.equal(await style('#scene-treatment', 'backdropFilter'), 'blur(9px)');
      if (width === 1280 || width === 390) await screenshot('journal-' + width + 'x' + height);
    }
    console.log('Journal responsive geometry verified');
    assert.equal(await style('#scene-treatment', 'backdropFilter'), 'blur(9px)');
    assert.equal(await style('#narrative-ui', 'background'), 'rgba(0, 0, 0, 0)');
    assert.equal(await style('#pause-menu', 'background'), 'rgba(0, 0, 0, 0)');
    assert.equal(await style('#inspection-ui', 'background'), 'rgba(0, 0, 0, 0)');
    await click('[data-status="confirmed"]');
    const green = await style('.evidence-entry[data-mark="confirmed"] .evidence-mark', 'color');
    assert.equal(await style('.track-entry[data-supported="true"] .track-state', 'color'), green);
    await click('[data-status="eliminated"]');
    const red = await style('.evidence-entry[data-mark="eliminated"] .evidence-mark', 'color');
    assert.equal(await style('.track-entry[data-track-status="eliminated"] .track-state', 'color'), red);
    await key('j', 'KeyJ', 74);
    assert.equal(await evaluate("document.querySelector('#journal-ui').open"), false);
    await key('j', 'KeyJ', 74);
    assert.equal(await evaluate("document.querySelector('#journal-ui').open"), true);
    console.log('Journal button and J shortcut verified');
    await key('j', 'KeyJ', 74);
    let points = await evaluate('officeProfile.targets()');
    assert.ok(points.length);
    let [w, h] = await evaluate('[innerWidth,innerHeight]');
    let x = (points[0].x + 1) * w / 2;
    let y = (1 - points[0].y) * h / 2;
    await mouse('mousePressed', x, y, { button: 'left', clickCount: 1 });
    await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
    await wait('officeProfile.snapshot().inspecting');
    for (const [width, height] of [[1920, 1080], [1280, 800], [1024, 768], [390, 844], [844, 390]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
      if (width < 700) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await settle();
      const label = await rect('#inspection-heading');
      assert.ok(Math.abs(label.x + label.width / 2 - width / 2) < 1, 'Inspection label is not viewport-centered.');
      assert.deepEqual(await rect('#investigation-objective'), desktopObjective);
      assert.ok((await rect('#close-inspection')).x > width / 2);
      if (width < 700) {
        const hint = await rect('.inspection-touch-hint');
        const journalButton = await rect('#journal-open');
        assert.ok(hint.bottom <= journalButton.y && hint.x >= 0 && hint.right <= width);
        assert.equal(await style('#scene-cursor', 'display'), 'none');
      }
      assert.equal(await style('#scene-treatment', 'backdropFilter'), 'blur(9px)');
      if (width === 1280 || width === 390) await screenshot('inspection-' + width + 'x' + height);
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await settle();
    [w, h] = await evaluate('[innerWidth,innerHeight]');
    assert.deepEqual(await rect('#investigation-objective'), desktopObjective);
    assert.ok((await rect('#close-inspection')).x > w / 2);
    await clickAt('#journal-open');
    await wait('!officeProfile.snapshot().inspecting');
    assert.equal(await evaluate('officeProfile.snapshot().inspecting'), false);
    assert.equal(await evaluate("document.querySelector('#journal-ui').open"), true);
    const mobileObjective = await rect('#investigation-objective');
    assert.deepEqual(mobileObjective, desktopObjective);
    await clickAt('#journal-open');
    assert.equal(await evaluate("document.querySelector('#journal-ui').open"), false);
    assert.deepEqual(await rect('#investigation-objective'), mobileObjective);
    points = await evaluate('officeProfile.targets()');
    const desktopTarget = points[0];
    x = (desktopTarget.x + 1) * w / 2;
    y = (1 - desktopTarget.y) * h / 2;
    await mouse('mouseMoved', x, y);
    await mouse('mousePressed', x, y, { button: 'left', clickCount: 1 });
    await mouse('mouseReleased', x, y, { button: 'left', clickCount: 1 });
    await wait('officeProfile.snapshot().inspecting');
    await clickAt('#pause-open');
    await wait('!officeProfile.snapshot().inspecting');
    assert.equal(await evaluate('officeProfile.snapshot().inspecting'), false);
    assert.equal(await evaluate('officeProfile.snapshot().paused'), true);
    await click('[data-action="resume"]');
    await clickAt('#pause-open');
    await click('[data-action="menu"]');
    await click('[data-action="confirm"]');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await settle();
    await click('#about-game');
    const link = await rect('#narrative-about a');
    assert.ok(link.y >= 0 && link.bottom <= 844 && link.right <= 390);
    await screenshot('about-mobile');
    console.log('Refinement browser checks passed. Screenshots: ' + artifacts);
  } else {
  if (!measureOnly) await screenshot('01-menu');
  await sample('menu');
  await click('#play-game');
  await wait('officeProfile.snapshot().cameraTransition');
  await wait('officeProfile.snapshot().cameraTransitionProgress > 0.05', 15000);
  const duringPlayTransition = await evaluate('officeProfile.snapshot().cameraPosition');
  assert.notDeepEqual(duringPlayTransition, [0, 1.65, 1.35], 'the Play camera should interpolate from the menu view');
  await wait('!officeProfile.snapshot().cameraTransition');
  assert.deepEqual(await evaluate('officeProfile.snapshot().cameraPosition'), [0, 1.5, 0.5]);
  assert.equal(await evaluate('officeProfile.snapshot().cameraFov'), 90);
  await wait("document.querySelector('#narrative-ui').open");
  const firstDialogue = "When people hear Library and Information Science, they usually think of libraries and librarians.";
  await wait("document.querySelector('#narrative-message').textContent.length > 0", 15000);
  const dialogueText = await evaluate("document.querySelector('#narrative-message').textContent");
  if (dialogueText.length < firstDialogue.length) {
    await click('#narrative-next');
    assert.equal(await evaluate("document.querySelector('#narrative-message').textContent"), firstDialogue,
      'Next should reveal the current message before advancing it');
  }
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
  await wait("Number(getComputedStyle(document.querySelector('.inspection-view')).opacity) > 0.99");
  if (!measureOnly) await screenshot('04-inspection');
  const initialInspection = await evaluate('officeProfile.snapshot().inspection');
  await mouse('mouseMoved', 640, 400);
  await mouse('mousePressed', 640, 400, { button: 'left', buttons: 1, clickCount: 1 });
  await mouse('mouseMoved', 710, 435, { button: 'left', buttons: 1 });
  await mouse('mouseReleased', 710, 435, { button: 'left', clickCount: 1 });
  await sleep(250);
  const rotatedInspection = await evaluate('officeProfile.snapshot().inspection');
  assert.notDeepEqual(rotatedInspection.cameraQuaternion, initialInspection.cameraQuaternion,
    'dragging the inspected prop should rotate its view');
  const distance = (position) => Math.hypot(...position);
  await mouse('mouseWheel', 640, 400, { deltaY: 120, deltaX: 0 });
  await sleep(250);
  const zoomedInspection = await evaluate('officeProfile.snapshot().inspection');
  assert.notEqual(distance(zoomedInspection.cameraPosition), distance(rotatedInspection.cameraPosition),
    'scrolling should smoothly zoom the inspected prop');
  await key('j', 'KeyJ', 74);
  await wait("document.querySelector('#journal-ui').open");
  await wait('!officeProfile.snapshot().inspecting');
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
    await wait("document.querySelector('#narrative-ui').open");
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
