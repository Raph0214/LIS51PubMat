import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createInteraction } from '../src/interaction/index.js';
import { createInvestigationSession } from '../src/investigation/session.js';
import { TRACKS } from '../src/props/catalog.js';
import { createPointerHints } from '../src/interaction/pointerHints.js';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('selection toggles and another possible track replaces it', () => {
  const session = createInvestigationSession();
  session.start(TRACKS[0]);
  session.select(TRACKS[0]);
  session.select(TRACKS[0]);
  assert.equal(session.selected, null);
  assert.ok(session.submit().error);
  session.select(TRACKS[1]);
  session.select(TRACKS[2]);
  assert.equal(session.selected, TRACKS[2]);
});

test('restarting after completion clears rotation and an in-flight drag', () => {
  const handlers = new Map();
  const canvas = {
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(name, fn) { handlers.set(name, fn); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    focus() {}, setPointerCapture() {}, hasPointerCapture: () => true,
    releasePointerCapture() {},
  };
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
  globalThis.document = { querySelector: () => ({ addEventListener() {}, classList: canvas.classList }) };
  globalThis.window = { addEventListener() {} };
  try {
    const camera = new THREE.PerspectiveCamera(90, 16 / 9);
    camera.lookAt(0, 0, -1);
    const initial = camera.quaternion.clone();
    const interaction = createInteraction({
      root: new THREE.Group(), props: new Map(), camera, canvas,
      scene: new THREE.Scene(), effects: { highlight() {} },
    });
    const event = (x, y) => ({ pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y });
    const session = createInvestigationSession();
    for (let i = 0; i < 3; i++) {
      session.start(TRACKS[0]);
      session.select(TRACKS[0]);
      session.submit();
      handlers.get('pointerdown')(event(20, 20));
      handlers.get('pointermove')(event(65, 50));
      interaction.update(0.05);
      assert.ok(camera.quaternion.angleTo(initial) > 0.01);
      interaction.reset();
      assert.ok(camera.quaternion.angleTo(initial) < 1e-7);
      handlers.get('pointermove')(event(90, 80));
      handlers.get('pointerup')(event(90, 80));
      assert.ok(camera.quaternion.angleTo(initial) < 1e-7);
    }
  } finally {
    globalThis.document = oldDocument;
    globalThis.window = oldWindow;
  }
});

test('prompt is centered below the pointer and clamped to the viewport', () => {
  const handlers = new Map();
  const hint = { hidden: true, style: {}, offsetWidth: 180, offsetHeight: 20 };
  let pending;
  createPointerHints({
    document: {
      documentElement: { clientWidth: 800, clientHeight: 600 },
      querySelector: () => hint, elementFromPoint: () => ({ id: 'inspection-canvas' }),
      addEventListener: (name, fn) => handlers.set(name, fn),
    },
    canLook: () => true, schedule: (fn) => { pending = fn; return 1; }, cancel() {},
  });
  const move = (x, y) => handlers.get('pointermove')({ pointerType: 'mouse', clientX: x, clientY: y });
  move(400, 200);
  pending();
  assert.equal(hint.style.left, '310px');
  assert.equal(hint.style.top, '216px');
  move(799, 599);
  assert.equal(hint.hidden, true);
  pending();
  assert.equal(hint.style.left, '612px');
  assert.equal(hint.style.top, '567px');
});

test('UI styles retain keyboard accessibility, red elimination and touch controls', () => {
  const css = read('src/style.css');
  const journal = read('src/journal/journal.css');
  const menus = read('src/menus/menus.css');
  const narrative = read('src/narrative/narrative.css');
  assert.match(css, /button:focus-visible/);
  assert.match(css, /#inspection-canvas\s*\{\s*cursor: inherit !important/);
  assert.match(css, /--scene-blur:\s*blur\(9px\)/);
  assert.match(css, /#scene-treatment\s*\{[^}]*backdrop-filter: blur\(0px\)[^}]*transition:[^}]*backdrop-filter/);
  assert.match(css, /@media \(pointer: coarse\)[\s\S]*?kbd\s*\{\s*display: none/);
  assert.match(journal, /\.track-choice:disabled \.track-state[\s\S]*?color: #974b42/);
  assert.match(menus, /radial-gradient/);
  assert.match(narrative, /\.narrative-actions\s*\{[^}]*display: flex/);
  assert.match(narrative, /@media \(max-width: 480px\)[\s\S]*?data-view="failure"[\s\S]*?flex-direction: column/);
  for (const path of ['src/menus/index.js', 'src/narrative/index.js', 'src/interaction/index.js']) {
    assert.doesNotMatch(read(path), /(?:play|next|button|close-inspection)'\)?\.focus\(/);
  }
});

test('all scene overlays reuse the same distinct vignette, blur and tint', () => {
  const css = read('src/style.css');
  const menus = read('src/menus/menus.css');
  const narrative = read('src/narrative/narrative.css');
  const narrativeLogic = read('src/narrative/index.js');
  assert.match(css, /--scene-vignette:\s*radial-gradient/);
  assert.match(css, /#scene-treatment\s*\{[^}]*background-image:\s*var\(--scene-vignette\)[^}]*backdrop-filter:\s*blur\(0px\)[^}]*transition:[^}]*backdrop-filter/);
  assert.match(css, /body:has\(#narrative-ui\[open\]\) #scene-treatment/);
  assert.match(css, /body:has\(#journal-ui\[open\]\) #scene-treatment/);
  assert.match(css, /body:has\(#pause-menu:not\(\[hidden\]\):not\(\[data-transition="leaving"\]\)\) #scene-treatment/);
  assert.match(css, /body:has\(#inspection-ui:not\(\[hidden\]\):not\(\[data-closing="true"\]\)\) #scene-treatment/);
  assert.match(menus, /#pause-menu\s*\{\s*background: transparent/);
  assert.match(menus, /\.pause-panel\s*\{[^}]*box-sizing: border-box/);
  assert.match(narrative, /#narrative-ui::backdrop\s*\{\s*background: transparent/);
  assert.match(narrative, /\.dialogue-letter\s*\{\s*opacity: 0;\s*transition: opacity var\(--text-transition-duration\) ease;\s*transition-delay: var\(--letter-delay, 0ms\)/);
  assert.match(narrative, /\.dialogue-letter\.is-visible\s*\{\s*opacity: 1/);
  assert.match(narrative, /\.narrative-content\s*\{[\s\S]*?position: absolute;[\s\S]*?top: 50%;[\s\S]*?left: 50%;[\s\S]*?transform: translate\(-50%, -50%\);[\s\S]*?transition: opacity/);
  assert.match(narrative, /#narrative-ui\.is-changing \.narrative-content\s*\{\s*opacity: 0/);
  assert.doesNotMatch(narrative, /#narrative-ui\.is-changing \.narrative-content\s*\{[^}]*transform/);
  assert.doesNotMatch(narrative, /#narrative-ui\[open\]\[data-view="about"\]\s*\{[^}]*display: flex/);
  assert.match(narrativeLogic, /content\.addEventListener\('transitionend', viewChangeListener\)/);
  assert.doesNotMatch(narrativeLogic, /content\.addEventListener\('transitioncancel'/);
  assert.doesNotMatch(narrativeLogic, /viewChangeTimer/);
  assert.match(css, /transition: background-color 155ms ease-out, backdrop-filter 155ms ease-out/);
  assert.match(css, /transition-duration: 240ms/);
  assert.doesNotMatch(css, /body:has\(#journal-ui\[open\]\) #pause-open/);
  assert.doesNotMatch(css, /body:has\(#journal-ui\[open\]\) #journal-open/);
});

test('investigation is prepared on return to the menu, while Begin only opens play', () => {
  const main = read('src/main.js');
  assert.match(main, /onBegin\(\)\s*\{\s*if \(!officeReady\) return false/);
  assert.match(main, /onMenu\(\)\s*\{\s*journal\.close\(\);\s*investigationEvents\.end\(\);\s*if \(!resetInvestigation\(\)\) return/);
});

test('mobile UI typography is reduced while touch target sizes remain usable', () => {
  const base = read('src/style.css');
  const menus = read('src/menus/menus.css');
  const journal = read('src/journal/journal.css');
  const narrative = read('src/narrative/narrative.css');
  assert.match(menus, /@media \(max-width: 700px\)[\s\S]*?#play-game, #about-game \{ font-size: clamp/);
  assert.match(menus, /#pause-options button, #pause-details button \{ min-height: 44px; font-size: 1\.15rem/);
  assert.match(journal, /@media \(max-width: 650px\)[\s\S]*?#journal-title \{ font-size: 1\.15rem/);
  assert.match(narrative, /@media \(max-width: 600px\)[\s\S]*?#narrative-message \{ font-size: clamp\(1\.1rem/);
  assert.match(base, /@media \(max-width: 600px\)[\s\S]*?#inspection-title \{ font-size: clamp/);
  assert.match(base, /#close-inspection\s*\{[^}]*min-height: 44px/);
});
