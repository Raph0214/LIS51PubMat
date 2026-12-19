import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { inspectScene } from './scene/metadata.js';
import { externalTextures } from './scene/externalTextures.js';
import { configureLighting, configureShadows } from './scene/lighting.js';
import { restoreMaterialMaps } from './scene/materials.js';
import { createPostProcessing } from './scene/postprocessing.js';
import { captureRoomProbe } from './scene/reflections.js';
import { createInteraction } from './interaction/index.js';

const status = document.querySelector('#status');
const canvas = document.querySelector('#office');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x25272c);
const camera = new THREE.PerspectiveCamera(90, 1, 0.05, 100);
camera.position.set(0, 1.5, 0.5);
camera.lookAt(0, 1.5, -1);

const lightingReady = configureLighting(renderer, scene, `${import.meta.env.BASE_URL}assets/`);
const effects = createPostProcessing(renderer, scene, camera);
let interaction;

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  effects.composer.setSize(width, height);
  interaction?.resize(camera.aspect);
}
window.addEventListener('resize', resize);
resize();
let previousTime = performance.now();
renderer.setAnimationLoop((time) => {
  const delta = Math.min((time - previousTime) / 1000, 0.05);
  previousTime = time;
  interaction?.update(delta);
  effects.composer.render();
});

const assetUrl = `${import.meta.env.BASE_URL}assets/game.glb`;
new GLTFLoader().register(externalTextures(assetUrl)).load(assetUrl, async (gltf) => {
  const inspection = inspectScene(gltf.scene);
  // The exported prop meshes are templates stored above the office.
  for (const prop of inspection.props.values()) prop.visible = false;
  for (const variant of inspection.variants) variant.object.visible = false;
  // The exported Human mesh sits at the camera position and obstructs the room.
  const human = gltf.scene.getObjectByName('Human');
  if (human) human.visible = false;
  gltf.scene.traverse((object) => {
    if (object.isLight || object.isCamera) object.visible = false;
  });
  configureShadows(gltf.scene);
  const materialsReady = restoreMaterialMaps(gltf.scene, `${import.meta.env.BASE_URL}assets/`);
  scene.add(gltf.scene);
  renderer.shadowMap.needsUpdate = true;
  const [hasSky] = await Promise.all([lightingReady, materialsReady]);
  if (hasSky) {
    try {
      captureRoomProbe(renderer, scene);
    } catch (error) {
      console.warn('Room probe unavailable; keeping sky lighting', error);
    }
  }
  interaction = createInteraction({ root: gltf.scene, props: inspection.props, camera, canvas, scene, effects });
  document.querySelector('#reticle').hidden = false;
  document.querySelector('#control-hint').hidden = false;
  if (import.meta.env.DEV) {
    const report = {
      props: [...inspection.props.values()].map((object) => ({
        name: object.userData.name, ...object.userData,
        groups: inspection.locatorsFor(object).map((group) => group.length),
      })),
      groups: Object.fromEntries([...inspection.groups].map(([name, nodes]) => [name, nodes.length])),
      variants: inspection.variants.map(({ object, parent }) => ({
        name: object.userData.name, variant: object.userData.variant, parent: parent?.userData.name ?? null,
      })),
      warnings: inspection.warnings,
    };
    console.info('GLB inspection ' + JSON.stringify(report));
  }
  status.hidden = true;
}, undefined, (error) => {
  console.error(error);
  status.textContent = 'The office could not be loaded. Check the console for details.';
});
