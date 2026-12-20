import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createExternalTexturePlugin } from '../src/scene/externalTextures.js';

test('external GLB textures share one GPU texture per image and sampler', async (context) => {
  const originalWindow = globalThis.window;
  globalThis.window = { location: { href: 'https://game.example/' } };
  context.after(() => { globalThis.window = originalWindow; });

  const parser = {
    json: {
      images: [
        { uri: 'Textures/shared.png' },
        { uri: 'Textures/shared.png' },
        { uri: 'Textures/shared.png' },
      ],
      samplers: [
        { magFilter: 9729, minFilter: 9987 },
        { magFilter: 9728, minFilter: 9984 },
      ],
      textures: [
        { source: 0, sampler: 0 },
        { source: 1, sampler: 0 },
        { source: 2, sampler: 1 },
      ],
    },
    options: { manager: {} },
    associations: new Map(),
  };
  const loadedUrls = [];
  const plugin = createExternalTexturePlugin(parser, '/assets/game.glb', async (url) => {
    loadedUrls.push(url);
    return new THREE.Texture();
  });

  const [first, sameSampler, differentSampler] = await Promise.all([
    plugin.loadTexture(0),
    plugin.loadTexture(1),
    plugin.loadTexture(2),
  ]);

  assert.strictEqual(first, sameSampler);
  assert.notStrictEqual(first, differentSampler);
  assert.equal(loadedUrls.length, 2);
  assert.equal(first.magFilter, THREE.LinearFilter);
  assert.equal(sameSampler.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(differentSampler.magFilter, THREE.NearestFilter);
  assert.equal(differentSampler.minFilter, THREE.NearestMipmapNearestFilter);
  assert.deepEqual(parser.associations.get(first), { textures: 0 });
  assert.deepEqual(parser.associations.get(differentSampler), { textures: 2 });
});
