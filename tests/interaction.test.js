import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { horizontalLookLimit, createCameraLook } from '../src/interaction/cameraLook.js';
import { createTargeting } from '../src/interaction/targeting.js';
import { createInteraction } from '../src/interaction/index.js';
import { readFileSync } from 'node:fs';

test('horizontal view edge reaches the door midpoint at common aspect ratios', () => {
  for (const aspect of [4 / 3, 16 / 9, 21 / 9]) {
    const camera = new THREE.PerspectiveCamera(90, aspect);
    const edgeAngle = horizontalLookLimit(camera) + Math.atan(Math.tan(Math.PI / 4) * aspect);
    assert.ok(Math.abs(edgeAngle - Math.atan2(1.75, -0.875)) < 1e-9);
  }
});

test('mouse look keeps the camera fixed and preserves pitch bounds', () => {
  const listeners = new Map();
  const canvas = {
    addEventListener: (name, handler) => listeners.set(name, handler),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  };
  const camera = new THREE.PerspectiveCamera(90, 16 / 9);
  camera.position.set(0, 1.5, 0.5);
  const look = createCameraLook(camera, canvas);
  for (const [y, pitch] of [[0, 45], [100, -75]]) {
    listeners.get('pointermove')({ clientX: 100, clientY: y });
    for (let i = 0; i < 100; i++) look.update(0.05);
    const rotation = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    assert.ok(Math.abs(THREE.MathUtils.radToDeg(rotation.x) - pitch) < 0.01);
    assert.ok(Math.abs(rotation.y + horizontalLookLimit(camera)) < 0.01);
    assert.deepEqual(camera.position.toArray(), [0, 1.5, 0.5]);
  }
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

test('hover highlights without a label and inspection shows the label until closed', () => {
  function element() {
    const listeners = new Map();
    return {
      hidden: true, textContent: '',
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
    const prop = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    prop.position.z = -3;
    prop.userData = { type: 'track', label: 'Ledger' };
    root.add(prop);
    const canvas = element();
    const camera = new THREE.PerspectiveCamera(90, 1);
    let highlighted;
    let disposed = false;
    const interaction = createInteraction({
      root, props: new Map(), camera, canvas, scene: new THREE.Scene(),
      effects: { highlight: (object) => { highlighted = object; } },
      inspectionFactory: () => ({ render() {}, dispose() { disposed = true; } }),
    });
    canvas.emit('pointermove', { clientX: 50, clientY: 50 });
    interaction.update(0.04);
    assert.equal(highlighted, prop);
    assert.equal(elements.get('#inspection-ui').hidden, true);
    assert.equal(elements.get('#inspection-title').textContent, '');
    globalThis.window.emit('keydown', { key: 'e' });
    assert.equal(elements.get('#inspection-title').textContent, 'Ledger');
    assert.equal(elements.get('#inspection-ui').hidden, false);
    assert.equal(highlighted, null);
    globalThis.window.emit('keydown', { key: 'Escape', preventDefault() {} });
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

test('inspection overlay declares a backdrop blur', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /#inspection-ui\s*\{[^}]*backdrop-filter:\s*blur\(/);
});
