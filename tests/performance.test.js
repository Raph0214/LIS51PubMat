import test from 'node:test';
import assert from 'node:assert/strict';
import { addBlenderColorOutput } from '../src/scene/blenderColor.js';

function composer() {
  const passes = [];
  return {
    passes,
    addPass(pass) { passes.push(pass); },
    removePass(pass) { passes.splice(passes.indexOf(pass), 1); },
  };
}

test('office and inspection color pipelines share one downloaded AGX lookup table', async (context) => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(65 ** 3 * 4 * 2) };
  };
  context.after(() => { globalThis.fetch = originalFetch; });

  const office = composer();
  const inspection = composer();
  addBlenderColorOutput(office);
  addBlenderColorOutput(inspection);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(requests, 1);
  assert.equal(office.passes.length, 1);
  assert.equal(inspection.passes.length, 1);
  assert.equal(office.passes[0].uniforms.agxLut.value.isData3DTexture, true);
  assert.equal(inspection.passes[0].uniforms.agxLut.value.isData3DTexture, true);
  assert.equal(office.passes[0].uniforms.agxLut.value.image.data.buffer,
    inspection.passes[0].uniforms.agxLut.value.image.data.buffer);
});
