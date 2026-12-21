import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { inspectScene } from '../src/scene/metadata.js';
import { createPropCatalog, normalizeName } from '../src/props/catalog.js';
import { contextMessages } from '../src/props/messages.js';
import { CONTEXT_MESSAGES } from '../src/gameData.js';
import { createLocatorPools } from '../src/props/locators.js';
import { planInvestigation } from '../src/props/investigation.js';
import { createPropManager } from '../src/props/manager.js';
import { createInvestigationSession } from '../src/investigation/session.js';

function loadCatalog() {
  const binary = fs.readFileSync(new URL('../public/assets/game.glb', import.meta.url));
  const gltf = JSON.parse(binary.subarray(20, 20 + binary.readUInt32LE(12)));
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry();
  for (const node of gltf.nodes) {
    const object = node.mesh === undefined ? new THREE.Object3D() : new THREE.Mesh(geometry);
    object.name = node.name;
    object.userData = { name: node.name, ...node.extras };
    if (node.translation) object.position.fromArray(node.translation);
    if (node.rotation) object.quaternion.fromArray(node.rotation);
    if (node.scale) object.scale.fromArray(node.scale);
    root.add(object);
  }
  return { root, catalog: createPropCatalog(inspectScene(root), contextMessages) };
}

test('runtime context clue messages match GAME_DESIGN.md', () => {
  const design = fs.readFileSync(new URL('../GAME_DESIGN.md', import.meta.url), 'utf8');
  const section = design.split('### Context Clue Messages')[1]?.split(/\n### /)[0];
  assert.ok(section, 'context clue messages exist in GAME_DESIGN.md');
  const documented = {};
  let clue;
  for (const line of section.split(/\r?\n/)) {
    const heading = line.match(/^\*\*\d+\.\s+(.+?)\*\*$/);
    if (heading) {
      clue = heading[1];
      documented[clue] = {};
      continue;
    }
    const message = line.match(/^- \*\*(.+?):\*\* "(.*)"$/);
    if (clue && message) documented[clue][message[1]] = message[2];
  }
  assert.deepEqual(CONTEXT_MESSAGES, documented);
});

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const expected = {
  Librarianship: ['Ledger', 'StatisticalReport', 'MembershipAgreement'],
  Archiving: ['Ledger', 'AuditTrail', 'PreservationSleeve'],
  'Information Technology': ['AuditTrail', 'StatisticalReport', 'MembershipAgreement'],
  'Health Information': ['Ledger', 'MembershipAgreement', 'PreservationSleeve'],
  'Legal Information': ['AuditTrail', 'MembershipAgreement', 'PreservationSleeve'],
  Finance: ['Ledger', 'AuditTrail', 'StatisticalReport'],
};

test('random investigations follow the design and never reuse locators', () => {
  const { catalog } = loadCatalog();
  const seen = new Set();
  const random = seededRandom(42);
  for (let i = 0; i < 500; i++) {
    const plan = planInvestigation(catalog, { random, optionalChance: 0.5 });
    seen.add(plan.targetTrack);
    const ofRole = (role) => plan.instances.filter((instance) => instance.role === role);
    assert.deepEqual(ofRole('clue').map(({ prop }) => prop.name).sort(), expected[plan.targetTrack].slice().sort());
    assert.equal(ofRole('distractor').length, 1);
    assert.ok(!expected[plan.targetTrack].includes(plan.distractor.name));
    const [context] = ofRole('context');
    assert.equal(ofRole('context').length, 1);
    assert.equal(context.template.userData.variant, plan.distractor.name);
    assert.equal(context.message, catalog.messages.get(normalizeName(plan.distractor.name)).get(normalizeName(context.prop.name)));
    assert.ok(context.message);
    assert.equal(ofRole('base').length, plan.optional.filter((option) => option.selected).length);
    assert.equal(new Set(plan.instances.map(({ locator }) => locator)).size, plan.instances.length);
    for (const prop of catalog.environment) {
      assert.equal(ofRole('environment').filter((instance) => instance.prop === prop).length, prop.amount);
    }
    for (const { prop, locator } of plan.instances) {
      assert.ok(prop.groups.some((group) => catalog.groups.get(group).includes(locator)));
    }
  }
  assert.equal(seen.size, 6);
});

test('optional context decisions and shared locator pools', () => {
  const { catalog } = loadCatalog();
  for (const chance of [0, 1]) {
    const plan = planInvestigation(catalog, { random: seededRandom(7), optionalChance: chance });
    assert.equal(plan.instances.filter(({ role }) => role === 'base').length, chance * 2);
  }
  const shared = {};
  const other = {};
  const pools = createLocatorPools(new Map([['a', [shared]], ['b', [shared, other]]]), () => 0);
  assert.equal(pools.take(['a']), shared);
  assert.equal(pools.take(['a']), null);
  assert.equal(pools.take(['b']), other);
  assert.equal(pools.take(['b']), null);
});

test('reset replaces instances and keeps templates intact', () => {
  const { root, catalog } = loadCatalog();
  for (const prop of [...catalog.environment, ...catalog.track, ...catalog.context]) prop.object.visible = false;
  for (const prop of catalog.context) for (const template of prop.variants.values()) template.visible = false;
  const manager = createPropManager(root, catalog, { random: seededRandom(9), optionalChance: 1 });
  manager.reset();
  const group = root.getObjectByName('Investigation props');
  const old = group.children.slice();
  assert.ok(old.length);
  manager.reset();
  assert.ok(old.every((object) => object.parent === null));
  assert.equal(group.children.length, manager.current.instances.length);
  assert.ok(group.children.every((object) => object.visible && object.userData.label));
  const contextIndex = manager.current.instances.findIndex(({ role }) => role === 'context');
  assert.equal(group.children[contextIndex].userData.inspectionMessage, manager.current.instances[contextIndex].message);
  assert.ok(catalog.track.every((prop) => !prop.object.visible));
  for (const [index, { locator }] of manager.current.instances.entries()) {
    const position = group.children[index].getWorldPosition(new THREE.Vector3());
    assert.ok(position.distanceTo(locator.getWorldPosition(new THREE.Vector3())) < 1e-6);
  }
});

test('new sessions use the existing randomized investigation reset', () => {
  const { root, catalog } = loadCatalog();
  const manager = createPropManager(root, catalog, { random: seededRandom(41), optionalChance: 0.5 });
  const session = createInvestigationSession();
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const plan = manager.reset();
    seen.add(plan.targetTrack);
    session.start(plan.targetTrack);
    assert.equal(session.selected, null);
    assert.equal(session.completed, false);
    session.select(plan.targetTrack);
    assert.deepEqual(session.submit(), { result: 'success' });
    assert.equal(root.getObjectByName('Investigation props').children.length, plan.instances.length);
  }
  assert.equal(seen.size, 6);
});
