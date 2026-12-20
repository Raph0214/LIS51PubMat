import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createCameraLook } from '../src/interaction/cameraLook.js';
import { createCameraTransition } from '../src/scene/cameraTransition.js';
import { createInspectionScene } from '../src/interaction/inspection.js';
import { createPointerHints } from '../src/interaction/pointerHints.js';
import { registerEnvironmentSource } from '../src/scene/environment.js';

test('camera reset restores the original rotation after dragging', () => {
  const camera = new THREE.PerspectiveCamera(90, 16 / 9);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(0.1, 0.2, 0);
  const initial = camera.quaternion.clone();
  const look = createCameraLook(camera);
  look.rotate(30, 20, 100, 100);
  look.update(0.05);
  assert.ok(!camera.quaternion.equals(initial));
  look.reset();
  assert.ok(camera.quaternion.angleTo(initial) < 1e-7);
});

test('Play camera transition eases from the menu view and always reaches the game pose', () => {
  const camera = new THREE.PerspectiveCamera(90, 16 / 9);
  camera.position.set(0, 1.5, 0.5);
  camera.lookAt(0, 1.5, -1);
  const gamePosition = camera.position.clone();
  const gameRotation = camera.quaternion.clone();
  const menu = new THREE.PerspectiveCamera(100, 16 / 9);
  menu.position.set(0, 1.65, 1.35);
  menu.lookAt(0, 1.5, -1.2);
  const transition = createCameraTransition(camera);

  for (let replay = 0; replay < 3; replay++) {
    transition.start(menu);
    assert.deepEqual(camera.position.toArray(), menu.position.toArray());
    assert.ok(camera.quaternion.angleTo(menu.quaternion) < 1e-7);
    transition.update(0.1);
    assert.notDeepEqual(camera.position.toArray(), menu.position.toArray());
    assert.ok(camera.position.distanceTo(gamePosition) > 0);
    for (let i = 0; i < 30; i++) transition.update(0.05);
    assert.deepEqual(camera.position.toArray(), gamePosition.toArray());
    assert.ok(camera.quaternion.angleTo(gameRotation) < 1e-7);
    assert.equal(camera.fov, 90);
  }
});

test('reduced-motion Play camera transition finishes immediately', () => {
  const camera = new THREE.PerspectiveCamera(90, 1);
  camera.position.set(0, 1, 1);
  const target = camera.position.clone();
  const menu = new THREE.PerspectiveCamera(100, 1);
  menu.position.set(0, 2, 2);
  const transition = createCameraTransition(camera, { reducedMotion: true });
  transition.start(menu);
  assert.deepEqual(camera.position.toArray(), target.toArray());
  assert.equal(transition.isActive, false);
});

test('inspection uses the template pose and CPU backed sky instead of the office GPU probe', () => {
  const office = new THREE.Scene();
  const sky = new THREE.Texture();
  office.environment = new THREE.Texture();
  const rotation = new THREE.Euler(0, Math.PI, 0);
  registerEnvironmentSource(office, sky, 0.75, rotation);
  const object = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.01, 0.3), new THREE.MeshStandardMaterial());
  object.rotation.y = 1.4;
  object.userData.inspectionRotation = [0, 0, 0, 1];
  const first = createInspectionScene(object, office, 1);
  const second = createInspectionScene(object, office, 1);
  const model = first.scene.children.find((child) => child.isGroup).children[0];
  assert.deepEqual(model.quaternion.toArray(), [0, 0, 0, 1]);
  assert.equal(first.scene.environment, sky);
  assert.equal(first.scene.environmentIntensity, 0.75);
  assert.equal(first.scene.environmentRotation.y, Math.PI);
  assert.ok(first.camera.position.y > first.camera.position.z);
  assert.deepEqual(first.camera.position.toArray(), second.camera.position.toArray());
});

test('pointer hints appear after stopping anywhere on either canvas and hide on movement', () => {
  const handlers = new Map();
  const hint = { hidden: true, style: {}, offsetWidth: 180 };
  let hit = { id: 'office' };
  let pending;
  const doc = {
    documentElement: { clientWidth: 800, clientHeight: 600 },
    querySelector: () => hint,
    elementFromPoint: () => hit,
    addEventListener: (name, handler) => handlers.set(name, handler),
  };
  createPointerHints({
    document: doc, canLook: () => true,
    schedule: (callback) => { pending = callback; return 1; },
    cancel: () => { pending = null; },
  });
  const move = (pointerType = 'mouse') => handlers.get('pointermove')({ pointerType, clientX: 40, clientY: 50 });
  move();
  assert.equal(hint.hidden, true);
  pending();
  assert.equal(hint.innerHTML, 'Drag to look | Click or press <kbd>E</kbd> to inspect');
  move();
  assert.equal(hint.hidden, true);
  hit = { id: 'inspection-canvas' };
  pending();
  assert.equal(hint.innerHTML, 'Drag to rotate | Scroll to zoom');
  move('touch');
  assert.equal(hint.hidden, true);
  assert.equal(pending, null);
});

test('loading hides the office and dialogue reserves a fixed button row', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const dialogue = readFileSync(new URL('../src/narrative/narrative.css', import.meta.url), 'utf8');
  assert.match(css, /body:not\(\.scene-ready\) #office\s*\{\s*visibility: hidden/);
  assert.match(dialogue, /grid-template-rows: min\(17rem, 48dvh\) auto/);
  assert.match(dialogue, /\.narrative-actions\s*\{\s*grid-area: 2 \/ 1/);
});
