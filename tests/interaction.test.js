import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { horizontalLookLimit, createCameraLook } from '../src/interaction/cameraLook.js';
import { createTargeting } from '../src/interaction/targeting.js';
import { createInteraction } from '../src/interaction/index.js';
import { createInspectionScene } from '../src/interaction/inspection.js';
import { OutlinePass } from 'three/addons/postprocessing/OutlinePass.js';
import { createOutlineFade } from '../src/scene/postprocessing.js';
import { readFileSync } from 'node:fs';

test('horizontal view edge reaches the door midpoint at common aspect ratios', () => {
  for (const aspect of [4 / 3, 16 / 9, 21 / 9]) {
    const camera = new THREE.PerspectiveCamera(90, aspect);
    const edgeAngle = horizontalLookLimit(camera) + Math.atan(Math.tan(Math.PI / 4) * aspect);
    assert.ok(Math.abs(edgeAngle - Math.atan2(1.75, -0.875)) < 1e-9);
  }
});

test('mouse look keeps the camera fixed and preserves pitch bounds', () => {
  const camera = new THREE.PerspectiveCamera(90, 16 / 9);
  camera.position.set(0, 1.5, 0.5);
  const look = createCameraLook(camera);
  for (const [dy, pitch] of [[100, 45], [-200, -75]]) {
    look.rotate(100, dy, 100, 100);
    for (let i = 0; i < 12; i++) look.update(0.05);
    const rotation = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    assert.ok(Math.abs(THREE.MathUtils.radToDeg(rotation.x) - pitch) < 0.01);
    assert.ok(Math.abs(rotation.y - horizontalLookLimit(camera)) < 0.01);
    assert.deepEqual(camera.position.toArray(), [0, 1.5, 0.5]);
  }
});

test('camera drag eases toward its target and settles without moving the player', () => {
  const camera = new THREE.PerspectiveCamera(90, 16 / 9);
  camera.position.set(0, 1.5, 0.5);
  const look = createCameraLook(camera);
  const start = camera.quaternion.clone();
  look.rotate(35, -18, 100, 100);
  assert.ok(camera.quaternion.equals(start), 'drag input should set a target, not jump the view');
  look.update(1 / 60);
  const moving = camera.quaternion.clone();
  assert.ok(moving.angleTo(start) > 0);
  for (let i = 0; i < 30; i++) look.update(0.05);
  const settled = camera.quaternion.clone();
  assert.equal(look.update(0.05), false, 'camera look reports settled so demand rendering can stop');
  assert.ok(settled.angleTo(camera.quaternion) < 1e-5);
  assert.deepEqual(camera.position.toArray(), [0, 1.5, 0.5]);
});

test('targeting uses the cursor position and resolves mesh ancestors', () => {
  const root = new THREE.Group();
  const prop = new THREE.Group();
  prop.position.set(1, 0, -3);
  prop.userData = { type: 'environment', label: 'Desk' };
  prop.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial()));
  root.add(prop);
  const camera = new THREE.PerspectiveCamera(90, 1);
  const targeting = createTargeting(root, new Map());
  assert.equal(targeting.find(camera, new THREE.Vector2(0, 0)), null);
  assert.equal(targeting.find(camera, new THREE.Vector2(1 / 3, 0))?.label, 'Desk');
  assert.equal(targeting.find(camera, null), null);
});

test('hover outline fades in and out while retaining the existing target appearance', () => {
  const outline = { selectedObjects: [], edgeStrength: 2.5, enabled: false };
  const fade = createOutlineFade(outline);
  const target = new THREE.Group();
  fade.select(target);
  assert.equal(outline.enabled, false);
  assert.equal(fade.update(1 / 60), true);
  assert.ok(outline.edgeStrength > 0 && outline.edgeStrength < 2.5);
  assert.deepEqual(outline.selectedObjects, [target]);
  let animating = true;
  for (let i = 0; i < 30; i++) animating = fade.update(0.05);
  assert.equal(animating, false);
  assert.equal(outline.edgeStrength, 2.5);
  assert.equal(outline.enabled, true);
  fade.select(null);
  assert.deepEqual(outline.selectedObjects, [target]);
  for (let i = 0; i < 30; i++) animating = fade.update(0.05);
  assert.equal(animating, false);
  assert.equal(outline.edgeStrength, 0);
  assert.equal(outline.enabled, false);
  assert.deepEqual(outline.selectedObjects, []);
});

test('hover highlights without a label and inspection shows the label until closed', () => {
  function element() {
    const listeners = new Map();
    return {
      hidden: true, textContent: '', dataset: {},
      style: {},
      classList: { add() {}, remove() {}, toggle() {} },
      addEventListener: (name, handler) => listeners.set(name, handler),
      emit: (name, event = {}) => listeners.get(name)?.(event),
      focus() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    };
  }
  const elements = new Map();
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
  globalThis.document = { querySelector: (selector) => {
    if (!elements.has(selector)) elements.set(selector, element());
    return elements.get(selector);
  } };
  globalThis.window = element();
  try {
    const root = new THREE.Group();
    const prop = new THREE.Group();
    prop.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    prop.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial()));
    prop.position.z = -3;
    prop.userData = { type: 'track', label: 'Ledger' };
    root.add(prop);
    const canvas = element();
    const camera = new THREE.PerspectiveCamera(90, 1);
    let highlighted;
    let disposed = false;
    let journalOpen = false;
    const interaction = createInteraction({
      root, props: new Map(), camera, canvas, scene: new THREE.Scene(),
      effects: { highlight: (object) => { highlighted = object; } },
      isJournalOpen: () => journalOpen,
      isInteractionBlocked: () => journalOpen,
      inspectionFactory: () => ({ render() {}, dispose() { disposed = true; } }),
    });
    canvas.emit('pointermove', { clientX: 50, clientY: 50 });
    interaction.update(0.04);
    assert.equal(highlighted, prop);
    const outline = new OutlinePass(new THREE.Vector2(100, 100), root, camera, [highlighted]);
    outline._updateSelectionCache();
    assert.equal(outline._selectionCache.size, 2);
    outline.dispose();
    assert.equal(elements.get('#inspection-ui').hidden, true);
    assert.equal(elements.get('#inspection-title').textContent, '');
    journalOpen = true;
    globalThis.window.emit('keydown', { key: 'e' });
    assert.equal(elements.get('#inspection-ui').hidden, true);
    journalOpen = false;
    globalThis.window.emit('keydown', { key: 'e' });
    assert.equal(elements.get('#inspection-title').textContent, 'Ledger');
    assert.equal(elements.get('#inspection-ui').hidden, false);
    assert.equal(interaction.canOpenJournal(), true);
    assert.equal(highlighted, null);
    globalThis.window.emit('keydown', { key: 'Escape', preventDefault() {} });
    assert.equal(elements.get('#inspection-ui').hidden, true);
    assert.equal(disposed, true);

    const pointer = (pointerType, x, y) => ({ pointerType, pointerId: 1, button: 0, clientX: x, clientY: y });
    journalOpen = true;
    const beforeJournalInput = camera.quaternion.clone();
    canvas.emit('pointermove', pointer('mouse', 50, 50));
    canvas.emit('pointerdown', pointer('mouse', 50, 50));
    canvas.emit('pointermove', pointer('mouse', 75, 50));
    canvas.emit('pointerup', pointer('mouse', 75, 50));
    interaction.update(0.04);
    globalThis.window.emit('keydown', { key: 'e' });
    assert.ok(camera.quaternion.equals(beforeJournalInput));
    assert.equal(elements.get('#inspection-ui').hidden, true);
    assert.equal(highlighted, null);
    journalOpen = false;
    for (const type of ['mouse', 'touch']) {
      const before = camera.quaternion.clone();
      canvas.emit('pointermove', pointer(type, 60, 50));
      assert.ok(camera.quaternion.equals(before));
      canvas.emit('pointerdown', pointer(type, 50, 50));
      canvas.emit('pointermove', pointer(type, 75, 50));
      canvas.emit('pointerup', pointer(type, 75, 50));
      interaction.update(0.05);
      assert.ok(!camera.quaternion.equals(before));
      assert.equal(elements.get('#inspection-ui').hidden, true);
      const released = camera.quaternion.clone();
      canvas.emit('pointermove', pointer(type, 80, 50));
      assert.ok(camera.quaternion.equals(released));
    }
    camera.quaternion.identity();
    canvas.emit('pointerdown', pointer('touch', 50, 50));
    canvas.emit('pointerup', pointer('touch', 50, 50));
    assert.equal(elements.get('#inspection-ui').hidden, false);
    globalThis.window.emit('keydown', { key: 'Escape', preventDefault() {} });
    canvas.emit('pointerdown', pointer('mouse', 50, 50));
    canvas.emit('pointercancel', pointer('mouse', 50, 50));
    assert.equal(elements.get('#inspection-ui').hidden, true);
    canvas.emit('pointerdown', pointer('mouse', 50, 50));
    canvas.emit('pointerup', pointer('mouse', 50, 50));
    assert.equal(elements.get('#inspection-ui').hidden, false);
    interaction.closeInspection();
    assert.equal(elements.get('#inspection-ui').hidden, true);
    assert.equal(disposed, true);
    canvas.emit('pointerleave');
    interaction.update(0.04);
    assert.equal(highlighted, null);
  } finally {
    globalThis.document = oldDocument;
    globalThis.window = oldWindow;
  }
});

test('inspection marks the blur exit immediately for button, Escape, and programmatic closes', () => {
  function element() {
    const listeners = new Map();
    return {
      hidden: true, textContent: '', dataset: {}, style: {},
      classList: { add() {}, remove() {}, toggle() {} },
      addEventListener: (name, handler) => listeners.set(name, handler),
      emit: (name, event = {}) => listeners.get(name)?.(event),
      focus() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    };
  }
  const elements = new Map();
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
  globalThis.document = { querySelector: (selector) => {
    if (!elements.has(selector)) elements.set(selector, element());
    return elements.get(selector);
  } };
  globalThis.window = element();
  try {
    const root = new THREE.Group();
    const prop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    prop.position.z = -3;
    prop.userData = { type: 'track', label: 'Ledger' };
    root.add(prop);
    const canvas = element();
    const camera = new THREE.PerspectiveCamera(90, 1);
    let complete = false;
    const interaction = createInteraction({
      root, props: new Map(), camera, canvas, scene: new THREE.Scene(), effects: { highlight() {} },
      inspectionFactory: () => ({ setActive() {}, render: () => complete, dispose() {} }),
    });
    const overlay = elements.get('#inspection-ui');
    const open = () => {
      canvas.emit('pointermove', { clientX: 50, clientY: 50 });
      interaction.update(0.04);
      globalThis.window.emit('keydown', { key: 'e' });
      assert.equal(overlay.hidden, false);
      assert.equal(overlay.dataset.closing, undefined);
    };
    const finish = () => {
      assert.equal(overlay.dataset.closing, 'true');
      assert.equal(overlay.hidden, false, 'inspection stays rendered while its own exit animation finishes');
      complete = true;
      interaction.update(0.016);
      assert.equal(overlay.hidden, true);
      assert.equal(overlay.dataset.closing, undefined);
      complete = false;
    };
    open();
    elements.get('#close-inspection').emit('click');
    finish();
    open();
    globalThis.window.emit('keydown', { key: 'Escape', preventDefault() {} });
    finish();
    open();
    interaction.closeInspection();
    finish();
  } finally {
    globalThis.document = oldDocument;
    globalThis.window = oldWindow;
  }
});

test('inspection retains metallic materials, environment and office lights', () => {
  const office = new THREE.Scene();
  office.environment = new THREE.Texture();
  office.environmentIntensity = 0.75;
  office.environmentRotation.y = 1;
  const sun = new THREE.DirectionalLight(0xffeedd, 5);
  sun.position.set(3, 4, 5);
  office.add(sun, sun.target);
  const metal = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.2, normalMap: new THREE.Texture() });
  const object = new THREE.Mesh(new THREE.BoxGeometry(), metal);
  object.position.set(1, 2, 3);
  office.add(object);
  office.updateMatrixWorld(true);
  const { scene } = createInspectionScene(object, office, 1);
  const model = scene.children.find(child => child.isGroup).children[0];
  const light = scene.children.find(child => child.isDirectionalLight);
  assert.equal(model.material, metal);
  assert.equal(model.material.metalness, 1);
  assert.equal(scene.environment, office.environment);
  assert.equal(scene.environmentIntensity, office.environmentIntensity);
  assert.equal(scene.environmentRotation.y, office.environmentRotation.y);
  assert.equal(light.intensity, sun.intensity);
  assert.deepEqual(light.position.clone().sub(light.target.position).toArray(), sun.position.clone().sub(sun.target.position).toArray());
});

test('inspection uses the shared scene treatment for blur and tint', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /--scene-blur:\s*blur\(9px\)/);
  assert.match(css, /#scene-treatment\s*\{[^}]*background-image:\s*var\(--scene-vignette\)[^}]*backdrop-filter:\s*blur\(0px\)[^}]*transition:[^}]*backdrop-filter/);
  assert.match(css, /body:has\(#inspection-ui:not\(\[hidden\]\):not\(\[data-closing="true"\]\)\) #scene-treatment/);
  assert.match(css, /body:has\(#narrative-ui\[open\]\) #scene-treatment/);
  assert.match(css, /body:has\(#journal-ui\[open\]\) #scene-treatment/);
});
