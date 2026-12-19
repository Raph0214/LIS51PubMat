import * as THREE from 'three';

// Capture the furnished room once after its textures and sky have loaded.
// The resulting probe includes light reflected from the room's surfaces.
export function captureRoomProbe(renderer, scene) {
  const target = new THREE.WebGLCubeRenderTarget(256, {
    type: THREE.HalfFloatType,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
  });
  const camera = new THREE.CubeCamera(0.05, 50, target);
  camera.position.set(0, 1.5, 0.5);
  camera.update(renderer, scene);

  const generator = new THREE.PMREMGenerator(renderer);
  const probe = generator.fromCubemap(target.texture);
  scene.environment = probe.texture;
  scene.environmentIntensity = 1;
  scene.environmentRotation.set(0, 0, 0);
  generator.dispose();
  target.dispose();
  return probe;
}
