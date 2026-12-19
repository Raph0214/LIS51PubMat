import * as THREE from 'three';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { registerEnvironmentSource } from './environment.js';

// Values read from game.blend. Positions and rotations are in glTF coordinates.
const areaLights = [
  { position: [1.8, 3.0625, 0.475], rotation: [-0.5, 0.5, -0.5, 0.5], size: [0.025, 3.05], power: 10 },
  { position: [0, 3.0625, -1.05], rotation: [-0.70711, 0.70711, 0, 0], size: [0.025, 3.6], power: 10 },
  { position: [-1.8, 3.0625, 0.475], rotation: [-0.5, 0.5, 0.5, -0.5], size: [0.025, 3.05], power: 10 },
  { position: [0.00022, 1.26505, -0.64355], rotation: [-0.5, 0.5, 0.5, 0.5], size: [0.025, 1], power: 2 },
  { position: [0, 2.7, 0.5], rotation: [-0.5, 0.5, 0.5, 0.5], size: [0.5, 2.25], power: 10 },
];

export function configureLighting(renderer, scene, assetBase) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // The office and sun are static. Request an update when scene geometry changes.
  renderer.shadowMap.autoUpdate = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1;

  // Blender 5.2 uses a 2500 K sun. These are its linear temperature_color
  // components; the GLB intensity uses a different unit convention.
  const sun = new THREE.DirectionalLight(new THREE.Color(2.06763, 0.76932, 0.13943), 5);
  sun.target.position.set(0, 1, 0);
  sun.position.copy(sun.target.position).addScaledVector(new THREE.Vector3(-0.9058, 0.4226, 0.0316), 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.1, far: 20 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00005;
  sun.shadow.normalBias = 0.003;
  sun.shadow.radius = 5;
  scene.add(sun, sun.target);

  RectAreaLightUniformsLib.init();
  for (const config of areaLights) {
    // The five Blender area lights use 4500 K.
    const light = new THREE.RectAreaLight(new THREE.Color(1.3008, 0.9455, 0.6526), 1, ...config.size);
    light.power = config.power;
    light.position.fromArray(config.position);
    light.quaternion.fromArray(config.rotation).normalize();
    scene.add(light);
  }

  const url = `${assetBase}Textures/EveningSky/EveningSkyHDRI022B_1K_HDR.exr`;
  return new EXRLoader().loadAsync(url).then((texture) => {
    texture.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = texture;
    scene.environmentIntensity = 0.75;
    scene.environmentRotation.y = Math.PI;
    registerEnvironmentSource(scene, texture, scene.environmentIntensity, scene.environmentRotation);
    // Blender's world is visible through the windows (film transparent is off).
    scene.background = texture;
    scene.backgroundIntensity = 0.75;
    scene.backgroundRotation.y = Math.PI;
    if (import.meta.env.DEV) console.info('EveningSky EXR loaded', texture.image.width, texture.image.height);
    return true;
  }).catch((error) => {
    console.error('EveningSky EXR could not be loaded', error);
    return false;
  });
}

export function configureShadows(root) {
  root.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
}
