import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer, preview } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const standardWindowsBrowserPath = resolve(homedir(), 'AppData', 'Local', 'ms-playwright');
if (process.platform === 'win32' && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(standardWindowsBrowserPath)) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = standardWindowsBrowserPath;
}
const { chromium } = await import('playwright');
const outputArgument = process.argv.find((value) => value.startsWith('--output='));
const outputPath = outputArgument ? resolve(root, outputArgument.slice('--output='.length)) : null;
const screenshotsArgument = process.argv.find((value) => value.startsWith('--screenshots='));
const screenshotsPath = screenshotsArgument ? resolve(root, screenshotsArgument.slice('--screenshots='.length)) : null;
const networkMode = process.argv.find((value) => value.startsWith('--network='))?.slice('--network='.length) ?? 'normal';
const startupOnly = process.argv.includes('--startup-only');
const production = process.argv.includes('--production');
const seedArgument = process.argv.find((value) => value.startsWith('--seed='));
const randomSeed = seedArgument ? Number(seedArgument.slice('--seed='.length)) : 51051;
if (!['normal', 'throttled'].includes(networkMode)) throw new Error(`Unknown network mode: ${networkMode}`);
if (!Number.isSafeInteger(randomSeed)) throw new Error('Benchmark seed must be an integer.');
const serverOptions = { configFile: resolve(root, 'vite.config.js') };
const server = production
  ? await preview({ ...serverOptions, preview: { host: '127.0.0.1', port: 0, strictPort: false } })
  : await createServer({ ...serverOptions, server: { host: '127.0.0.1', port: 0, strictPort: false } });
let browser;
const failures = [];
const telemetryFailures = [];

function summarize(snapshot) {
  return {
    phase: snapshot.phase,
    inspecting: snapshot.inspecting,
    frameSamples: snapshot.frameSamples,
    frameMedianMs: snapshot.frameMedian,
    frameP95Ms: snapshot.frameP95,
    renderSubmissionMs: snapshot.renderTime,
    drawCalls: snapshot.render.calls,
    triangles: snapshot.render.triangles,
    points: snapshot.render.points,
    memory: snapshot.memory,
    inspection: snapshot.inspection,
    officeFramesSkippedForInspection: snapshot.officeFramesSkippedForInspection,
    cameraTransition: snapshot.cameraTransition,
  };
}

try {
  let benchmarkUrl;
  if (production) {
    const address = server.httpServer.address();
    benchmarkUrl = `http://127.0.0.1:${address.port}/LIS51PubMat/`;
  } else {
    await server.listen();
    benchmarkUrl = server.resolvedUrls.local[0];
  }
  browser = await chromium.launch({
    headless: true,
    args: ['--enable-webgl', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await page.addInitScript((seed) => {
    let state = seed >>> 0;
    Math.random = () => {
      state += 0x6d2b79f5;
      let value = state;
      value = Math.imul(value ^ value >>> 15, value | 1);
      value ^= value + Math.imul(value ^ value >>> 7, value | 61);
      return ((value ^ value >>> 14) >>> 0) / 4294967296;
    };
  }, randomSeed);
  if (networkMode === 'throttled') {
    const network = await page.context().newCDPSession(page);
    await network.send('Network.enable');
    await network.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 80,
      downloadThroughput: 2.5 * 1024 * 1024,
      uploadThroughput: 1024 * 1024,
      connectionType: 'cellular4g',
    });
  }
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('requestfailed', (request) => {
    const message = `${request.method()} ${request.url()}: ${request.failure()?.errorText}`;
    try {
      if (request.method() === 'POST' && new URL(request.url()).hostname.endsWith('.workers.dev')) telemetryFailures.push(message);
      else failures.push(message);
    } catch {
      failures.push(message);
    }
  });

  const navigationStarted = Date.now();
  await page.goto(`${benchmarkUrl}?profile`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((expectProfiler) => (
    (!expectProfiler || window.officeProfile)
    && document.querySelector('#play-game')
    && !document.querySelector('#play-game').disabled
  ), !production, { timeout: 180_000 });
  const sceneReadyMs = Date.now() - navigationStarted;
  const uiState = await page.evaluate(() => {
    const menu = document.querySelector('#main-menu');
    const play = document.querySelector('#play-game');
    const style = getComputedStyle(menu);
    return { menuHidden: menu.hidden, menuDisplay: style.display, menuOpacity: style.opacity, menuTransition: menu.dataset.transition ?? null, playDisabled: play.disabled };
  });
  const states = [];
  async function measure(name) {
    await page.waitForTimeout(3_250);
    if (production) {
      states.push({ name });
      process.stdout.write(`Measured ${name}\n`);
      return;
    }
    const snapshot = await page.evaluate(() => window.officeProfile.snapshot());
    states.push({ name, ...summarize(snapshot) });
    process.stdout.write(`Measured ${name}\n`);
  }
  async function screenshot(name) {
    if (!screenshotsPath) return;
    await mkdir(screenshotsPath, { recursive: true });
    await page.screenshot({ path: resolve(screenshotsPath, `${name}.png`) });
  }

  await measure('main-menu');
  await screenshot('main-menu');
  if (!startupOnly) {
    process.stdout.write('Advancing from main menu\n');
    await page.locator('#play-game').evaluate((element) => element.click());
    await page.waitForFunction(() => document.querySelector('#narrative-ui')?.open);
    await page.waitForTimeout(1_100);
    await measure('introduction-dialogue');
    await page.locator('#narrative-next').evaluate((element) => element.click());
    await page.waitForTimeout(800);
    await page.locator('#narrative-next').evaluate((element) => element.click());
    await page.waitForTimeout(500);
    await measure('dialogue-transition');
    await page.locator('#narrative-skip').evaluate((element) => element.click());
    await page.waitForFunction(() => !document.querySelector('#narrative-ui')?.open && window.officeProfile.snapshot().phase === 'investigation');
    await measure('active-investigation');
    await page.locator('#journal-open').evaluate((element) => element.click());
    await page.waitForFunction(() => document.querySelector('#journal-ui')?.open);
    await measure('journal-open');
    await page.locator('#journal-open').evaluate((element) => element.click());
    await page.waitForFunction(() => !document.querySelector('#journal-ui')?.open);

    const target = await page.evaluate(() => window.officeProfile.targets()[0] ?? null);
    if (!target) throw new Error('Profiler found no visible inspection target.');
    await page.mouse.click((target.x + 1) * 640, (1 - target.y) * 360);
    await page.waitForFunction(() => !document.querySelector('#inspection-ui')?.hidden);
    await measure('object-inspection');
    await screenshot('object-inspection');
    await page.locator('#close-inspection').evaluate((element) => element.click());
    await page.waitForFunction(() => document.querySelector('#inspection-ui')?.hidden);
  }

  const resources = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(({ name }) => new URL(name).pathname.includes('/assets/'))
    .map(({ name, duration, transferSize, encodedBodySize, decodedBodySize }) => ({
      path: new URL(name).pathname,
      durationMs: duration,
      transferBytes: transferSize,
      encodedBytes: encodedBodySize,
      decodedBytes: decodedBodySize,
    })));
  const context = await page.evaluate(() => ({
    userAgent: navigator.userAgent,
    webglRenderer: (() => {
      const gl = document.querySelector('#office').getContext('webgl2');
      const extension = gl?.getExtension('WEBGL_debug_renderer_info');
      return extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER) ?? 'unavailable';
    })(),
  }));
  const assetSummary = {
    count: resources.length,
    totalTransferBytes: resources.reduce((sum, asset) => sum + (asset.transferBytes ?? 0), 0),
    totalEncodedBytes: resources.reduce((sum, asset) => sum + (asset.encodedBytes ?? 0), 0),
  };
  const report = { date: new Date().toISOString(), context, production, networkMode, startupOnly, randomSeed, sceneReadyMs, uiState, assetSummary, states, resources, failures, telemetryFailures };
  const json = JSON.stringify(report, null, 2);
  if (outputPath) {
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, json + '\n');
  }
  process.stdout.write(json + '\n');
  if (failures.length) process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
}
