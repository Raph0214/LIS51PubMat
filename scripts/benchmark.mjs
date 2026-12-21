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
const sampleArgument = process.argv.find((value) => value.startsWith('--samples='));
const sampleCount = sampleArgument ? Number(sampleArgument.slice('--samples='.length)) : 3;
const seedArgument = process.argv.find((value) => value.startsWith('--seed='));
const randomSeed = seedArgument ? Number(seedArgument.slice('--seed='.length)) : 51051;
if (!['normal', 'throttled'].includes(networkMode)) throw new Error(`Unknown network mode: ${networkMode}`);
if (!Number.isSafeInteger(randomSeed)) throw new Error('Benchmark seed must be an integer.');
if (!Number.isSafeInteger(sampleCount) || sampleCount < 1 || sampleCount > 10) throw new Error('Benchmark samples must be an integer from 1 to 10.');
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
    drawCallsPerRenderedFrame: snapshot.render.calls,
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
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const value = message.text();
    // Chromium's generic resource error omits the URL. The matching requestfailed
    // event below retains the URL and classifies telemetry separately from assets.
    if (/^Failed to load resource: net::ERR_NAME_NOT_RESOLVED$/.test(value)) return;
    if (value.includes('.workers.dev')) telemetryFailures.push(value);
    else failures.push(value);
  });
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
  function median(values) {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return null;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }
  async function measure(name) {
    await page.waitForTimeout(500);
    if (production) {
      states.push({ name });
      process.stdout.write(`Measured ${name}\n`);
      return;
    }
    let previous = await page.evaluate(() => window.officeProfile.snapshot());
    const samples = [];
    for (let index = 0; index < sampleCount; index++) {
      await page.waitForTimeout(1_000);
      const snapshot = await page.evaluate(() => window.officeProfile.snapshot());
      samples.push({
        ...summarize(snapshot),
        sampleIndex: index + 1,
        renderedFrames: snapshot.renderFrameCount - previous.renderFrameCount,
        officeComposerRenders: snapshot.composerRenderCount - previous.composerRenderCount,
        inspectionUpdates: snapshot.inspectionUpdateCount - previous.inspectionUpdateCount,
        renderSubmissionCpuMs: snapshot.renderSubmissionTotal - previous.renderSubmissionTotal,
      });
      previous = snapshot;
    }
    const fields = ['renderedFrames', 'officeComposerRenders', 'inspectionUpdates', 'renderSubmissionCpuMs', 'frameMedianMs', 'frameP95Ms', 'drawCallsPerRenderedFrame'];
    states.push({
      name,
      samples,
      median: Object.fromEntries(fields.map((field) => [field, median(samples.map((sample) => sample[field]))])),
    });
    process.stdout.write(`Measured ${name}\n`);
  }
  async function screenshot(name) {
    if (!screenshotsPath) return;
    await mkdir(screenshotsPath, { recursive: true });
    await page.screenshot({ path: resolve(screenshotsPath, `${name}.png`) });
  }
  async function measureCameraTransition(name, start) {
    if (production) {
      const startedAt = Date.now();
      await start();
      await page.waitForFunction(() => document.querySelector('#narrative-ui')?.open);
      states.push({ name, durationMs: Date.now() - startedAt, completed: true });
      process.stdout.write(`Measured ${name}\n`);
      return;
    }
    const before = await page.evaluate(() => window.officeProfile.snapshot());
    const startedAt = Date.now();
    await start();
    await page.waitForFunction(() => window.officeProfile.snapshot().cameraTransitionProgress > 0.25);
    const during = await page.evaluate(() => window.officeProfile.snapshot());
    await page.waitForFunction(() => !window.officeProfile.snapshot().cameraTransition);
    const after = await page.evaluate(() => window.officeProfile.snapshot());
    states.push({
      name,
      durationMs: Date.now() - startedAt,
      renderedFrames: after.renderFrameCount - before.renderFrameCount,
      officeComposerRenders: after.composerRenderCount - before.composerRenderCount,
      renderSubmissionCpuMs: after.renderSubmissionTotal - before.renderSubmissionTotal,
      frameMedianMs: after.frameMedian,
      frameP95Ms: after.frameP95,
      duringFrameMedianMs: during.frameMedian,
      duringFrameP95Ms: during.frameP95,
    });
    process.stdout.write(`Measured ${name}\n`);
  }

  await measure('main-menu');
  await screenshot('main-menu');
  if (!startupOnly) {
    await page.locator('#about-game').evaluate((element) => element.click());
    await page.waitForFunction(() => document.querySelector('#narrative-ui')?.open
      && document.querySelector('#narrative-ui').dataset.view === 'about');
    await measure('about-screen');
    await page.locator('#narrative-next').evaluate((element) => element.click());
    await page.waitForFunction(() => !document.querySelector('#narrative-ui')?.open
      && !document.querySelector('#main-menu')?.hidden);
    await measure('returned-main-menu');
    process.stdout.write('Advancing from main menu\n');
    await measureCameraTransition('play-camera-transition', () => page.locator('#play-game').evaluate((element) => element.click()));
    await page.waitForFunction(() => document.querySelector('#narrative-ui')?.open);
    await measure('introduction-dialogue');
    await page.locator('#narrative-next').evaluate((element) => element.click());
    await page.waitForTimeout(800);
    await page.locator('#narrative-next').evaluate((element) => element.click());
    await page.waitForTimeout(500);
    await measure('dialogue-transition');
    await page.locator('#narrative-skip').evaluate((element) => element.click());
    if (production) {
      await page.waitForFunction(() => !document.querySelector('#narrative-ui')?.open
        && !document.querySelector('#office-actions')?.hidden);
    } else {
      await page.waitForFunction(() => !document.querySelector('#narrative-ui')?.open
        && !document.querySelector('#office-actions')?.hidden
        && window.officeProfile.snapshot().phase === 'investigation');
    }
    await measure('active-investigation');
    if (production) {
      await page.mouse.move(610, 360);
      await page.mouse.down();
      await page.mouse.move(670, 370, { steps: 4 });
      if (!await page.locator('#office.dragging').count()) throw new Error('Production camera drag did not enter its drag state.');
      await page.mouse.up();
    } else {
      const beforeDrag = await page.evaluate(() => window.officeProfile.snapshot());
      await page.mouse.move(610, 360);
      await page.mouse.down();
      for (let step = 0; step < 6; step++) {
        await page.mouse.move(610 + (step + 1) * 18, 360 + (step % 2 ? 4 : -4));
        await page.waitForTimeout(35);
      }
      const duringDrag = await page.evaluate(() => window.officeProfile.snapshot());
      await page.mouse.up();
      const afterDrag = await page.evaluate(() => window.officeProfile.snapshot());
      states.push({
        name: 'camera-drag',
        renderedFrames: afterDrag.renderFrameCount - beforeDrag.renderFrameCount,
        officeComposerRenders: afterDrag.composerRenderCount - beforeDrag.composerRenderCount,
        renderSubmissionCpuMs: afterDrag.renderSubmissionTotal - beforeDrag.renderSubmissionTotal,
        frameMedianMs: duringDrag.frameMedian,
        frameP95Ms: duringDrag.frameP95,
        camera: afterDrag.camera,
      });
    }
    await page.locator('#journal-open').evaluate((element) => element.click());
    await page.waitForFunction(() => document.querySelector('#journal-ui')?.open);
    await page.locator('#journal-evidence button[data-status="confirmed"]').first().click();
    await page.waitForFunction(() => document.querySelector('#journal-evidence .evidence-entry')?.dataset.mark === 'confirmed');
    const selectableTrack = page.locator('#journal-tracks .track-choice:not(:disabled)').first();
    await selectableTrack.click();
    if (await selectableTrack.getAttribute('aria-pressed') !== 'true') throw new Error('Journal did not select a possible track.');
    await selectableTrack.click();
    if (await selectableTrack.getAttribute('aria-pressed') !== 'false') throw new Error('Journal did not clear the selected track.');
    await measure('journal-open');
    await page.locator('#journal-open').evaluate((element) => element.click());
    await page.waitForFunction(() => !document.querySelector('#journal-ui')?.open);

    if (production) {
      const bounds = await page.locator('#office').boundingBox();
      let targetPoint = null;
      for (const vertical of [0.32, 0.46, 0.60, 0.74]) {
        for (const horizontal of [0.18, 0.34, 0.50, 0.66, 0.82]) {
          const x = bounds.x + bounds.width * horizontal;
          const y = bounds.y + bounds.height * vertical;
          await page.mouse.move(x, y);
          await page.waitForTimeout(60);
          if (await page.locator('#office.over-prop').count()) { targetPoint = { x, y }; break; }
        }
        if (targetPoint) break;
      }
      if (!targetPoint) throw new Error('Production walkthrough could not find an interactable office prop.');
      await page.mouse.click(targetPoint.x, targetPoint.y);
    } else {
      const target = await page.evaluate(() => window.officeProfile.targets()[0] ?? null);
      if (!target) throw new Error('Profiler found no visible inspection target.');
      await page.mouse.click((target.x + 1) * 640, (1 - target.y) * 360);
    }
    await page.waitForFunction(() => !document.querySelector('#inspection-ui')?.hidden);
    await measure('object-inspection');
    await screenshot('object-inspection');
    if (production) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(100);
      for (const selector of ['#inspection-title', '#close-inspection']) {
        const bounds = await page.locator(selector).boundingBox();
        if (!bounds || bounds.x < 0 || bounds.y < 0 || bounds.x + bounds.width > 390 || bounds.y + bounds.height > 844) {
          throw new Error(`Mobile production layout clips ${selector}.`);
        }
      }
    }
    await page.locator('#close-inspection').evaluate((element) => element.click());
    await page.waitForFunction(() => document.querySelector('#inspection-ui')?.hidden);
    if (production) {
      await page.locator('#journal-open').evaluate((element) => element.click());
      await page.waitForFunction(() => document.querySelector('#journal-ui')?.open);
      const journalBounds = await page.locator('#journal-ui').boundingBox();
      if (!journalBounds || journalBounds.x < 0 || journalBounds.y < 0
        || journalBounds.x + journalBounds.width > 390 || journalBounds.y + journalBounds.height > 844) {
        throw new Error('Mobile production journal extends outside the viewport.');
      }
      await page.locator('#journal-close').evaluate((element) => element.click());
      await page.locator('#pause-open').evaluate((element) => element.click());
      await page.waitForFunction(() => !document.querySelector('#pause-menu')?.hidden);
      await page.waitForFunction(() => {
        const panel = document.querySelector('#pause-menu');
        if (!panel) return false;
        const matrix = new DOMMatrixReadOnly(getComputedStyle(panel).transform);
        return Math.abs(matrix.m42) < 0.01;
      });
      const pausePanel = await page.locator('.pause-panel').boundingBox();
      if (!pausePanel || pausePanel.x < 0 || pausePanel.y < 0
        || pausePanel.x + pausePanel.width > 390 || pausePanel.y + pausePanel.height > 844) {
        throw new Error('Mobile production pause panel extends outside the viewport.');
      }
      await page.locator('#pause-options [data-action="resume"]').evaluate((element) => element.click());
      await page.waitForFunction(() => document.querySelector('#pause-menu')?.hidden);
      await page.setViewportSize({ width: 430, height: 932 });
      await page.locator('#journal-open').evaluate((element) => element.click());
      await page.waitForFunction(() => document.querySelector('#journal-ui')?.open);
      const wideJournal = await page.locator('#journal-ui').boundingBox();
      if (!wideJournal || wideJournal.x < 0 || wideJournal.y < 0
        || wideJournal.x + wideJournal.width > 430 || wideJournal.y + wideJournal.height > 932) {
        throw new Error('Wide mobile production journal extends outside the viewport.');
      }
      await page.locator('#journal-close').evaluate((element) => element.click());
      await page.waitForFunction(() => !document.querySelector('#journal-ui')?.open);
      states.push({ name: 'mobile-layout-390x844', passed: true }, { name: 'mobile-layout-430x932', passed: true });
    }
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
