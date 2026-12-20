import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
const lutUrl = new URL('../assets/blender-agx-srgb.rgba16f', import.meta.url).href;
let lutBufferPromise;

function loadAgxLut() {
  if (!lutBufferPromise) {
    lutBufferPromise = fetch(lutUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`Color table: HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((buffer) => {
        const size = 65;
        if (buffer.byteLength !== size ** 3 * 4 * 2) throw new Error('Invalid color table size');
        return buffer;
      })
      .catch((error) => {
        lutBufferPromise = undefined;
        throw error;
      });
  }
  return lutBufferPromise;
}

export function addBlenderColorOutput(composer) {
  // Keep the standard output available while the table loads.
  const fallback = new OutputPass();
  composer.addPass(fallback);
  loadAgxLut()
    .then((buffer) => {
      const size = 65;
      const lut = new THREE.Data3DTexture(new Uint16Array(buffer), size, size, size);
      lut.type = THREE.HalfFloatType;
      lut.format = THREE.RGBAFormat;
      lut.minFilter = lut.magFilter = THREE.LinearFilter;
      lut.unpackAlignment = 1;
      lut.needsUpdate = true;

      const output = new ShaderPass({
        uniforms: { tDiffuse: { value: null }, agxLut: { value: null } },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform highp sampler3D agxLut;
          varying vec2 vUv;
          void main() {
            vec4 color = texture2D(tDiffuse, vUv);
            vec3 coord = clamp((log2(max(color.rgb, vec3(0.000244140625))) + 12.0) / 20.0, 0.0, 1.0);
            coord = (coord * 64.0 + 0.5) / 65.0;
            gl_FragColor = vec4(texture(agxLut, coord).rgb, color.a);
          }`,
      });
      output.material.toneMapped = false;
      output.uniforms.agxLut.value = lut;
      composer.removePass(fallback);
      fallback.dispose();
      composer.addPass(output);
    })
    .catch((error) => console.warn('Using Three.js AgX output:', error));
}
