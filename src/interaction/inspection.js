import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { addBlenderColorOutput } from '../scene/blenderColor.js';

let viewerRenderer;
let viewerComposer;
let viewerPass;

export function createInspectionScene(object, office, aspect) {
  const scene = new THREE.Scene();
  scene.environment = office.environment;
  scene.environmentIntensity = office.environmentIntensity;
  scene.environmentRotation.copy(office.environmentRotation);

  const model = object.clone(true);
  model.visible = true;
  object.getWorldPosition(model.position);
  object.getWorldQuaternion(model.quaternion);
  object.getWorldScale(model.scale);
  const holder = new THREE.Group();
  holder.add(model);
  scene.add(holder);
  const bounds = new THREE.Box3().setFromObject(holder);
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  holder.position.copy(sphere.center).multiplyScalar(-1);

  const camera = new THREE.PerspectiveCamera(40, aspect, 0.01, 100);
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const fit = sphere.radius / Math.sin(halfFov) / Math.min(1, aspect);
  camera.position.set(0.7, 0.4, 1).normalize().multiplyScalar(Math.max(fit, 0.2) * 1.15);
  camera.far = Math.max(100, fit * 10);
  camera.updateProjectionMatrix();
  // Keep the office lights in the same coordinates relative to the prop.
  for (const light of office.children.filter((child) => child.isLight && child.visible)) {
    const copy = light.clone();
    copy.position.sub(sphere.center);
    copy.castShadow = false;
    if (light.target) {
      copy.target = light.target.clone();
      copy.target.position.sub(sphere.center);
      scene.add(copy.target);
    }
    scene.add(copy);
  }
  return { scene, camera, sphere, fit };
}

export function createInspection(object, canvas, office, aspect) {
  if (!viewerRenderer) {
    viewerRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false });
    viewerRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    viewerRenderer.outputColorSpace = THREE.SRGBColorSpace;
    viewerRenderer.toneMapping = THREE.AgXToneMapping;
    const size = viewerRenderer.getSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      samples: Math.min(window.matchMedia('(pointer: coarse)').matches ? 2 : 4, viewerRenderer.capabilities.maxSamples),
    });
    viewerComposer = new EffectComposer(viewerRenderer, target);
    viewerPass = new RenderPass(new THREE.Scene(), new THREE.Camera());
    viewerComposer.addPass(viewerPass);
    addBlenderColorOutput(viewerComposer);
  }
  viewerRenderer.setSize(window.innerWidth, window.innerHeight, false);
  viewerComposer.setSize(window.innerWidth, window.innerHeight);
  const { scene, camera, sphere, fit } = createInspectionScene(object, office, aspect);
  viewerPass.scene = scene;
  viewerPass.camera = camera;

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minDistance = Math.max(sphere.radius * 0.6, 0.05);
  controls.maxDistance = Math.max(fit * 4, 1);
  controls.update();
  return {
    scene, camera,
    resize(newAspect) {
      camera.aspect = newAspect;
      camera.updateProjectionMatrix();
      viewerRenderer.setSize(window.innerWidth, window.innerHeight, false);
      viewerComposer.setSize(window.innerWidth, window.innerHeight);
    },
    render() { viewerComposer.render(); },
    dispose() { controls.dispose(); },
  };
}
