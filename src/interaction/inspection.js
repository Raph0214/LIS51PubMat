import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { addBlenderColorOutput } from '../scene/blenderColor.js';
import { environmentSource } from '../scene/environment.js';

let viewerRenderer;
let viewerComposer;
let viewerPass;
const emptyScene = new THREE.Scene();
const emptyCamera = new THREE.Camera();

export function inspectionRenderStats() {
  if (!viewerRenderer) return null;
  return {
    ...viewerRenderer.info.memory,
    ...viewerRenderer.info.render,
    cameraPosition: viewerPass.camera.position.toArray(),
    cameraQuaternion: viewerPass.camera.quaternion.toArray(),
  };
}

export function createInspectionScene(object, office, aspect) {
  const scene = new THREE.Scene();
  const source = environmentSource(office);
  scene.environment = source?.texture ?? office.environment;
  scene.environmentIntensity = source?.intensity ?? office.environmentIntensity;
  scene.environmentRotation.copy(source?.rotation ?? office.environmentRotation);

  const model = object.clone(true);
  model.visible = true;
  const worldPosition = object.getWorldPosition(new THREE.Vector3());
  model.position.set(0, 0, 0);
  const orientation = object.userData.inspectionRotation
    ? new THREE.Quaternion().fromArray(object.userData.inspectionRotation)
    : object.getWorldQuaternion(new THREE.Quaternion());
  model.quaternion.copy(orientation);
  object.getWorldScale(model.scale);
  const holder = new THREE.Group();
  holder.add(model);
  scene.add(holder);
  const bounds = new THREE.Box3().setFromObject(holder, true);
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  const size = bounds.getSize(new THREE.Vector3());
  // Exported documents lie on the template's XZ plane. Calendars stand upright.
  const flat = size.y < Math.min(size.x, size.z) * 0.5;
  holder.position.copy(sphere.center).multiplyScalar(-1);

  const camera = new THREE.PerspectiveCamera(40, aspect, 0.01, 100);
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const fit = sphere.radius / Math.sin(halfFov) / Math.min(1, aspect);
  const direction = flat ? new THREE.Vector3(0, 1, 0.65) : new THREE.Vector3(0.25, 0.35, 1);
  camera.position.copy(direction.applyQuaternion(orientation).normalize()).multiplyScalar(Math.max(fit, 0.2) * 1.45);
  camera.lookAt(0, 0, 0);
  camera.far = Math.max(100, fit * 10);
  camera.updateProjectionMatrix();
  // Keep the office lights in the same coordinates relative to the prop.
  for (const light of office.children.filter((child) => child.isLight && child.visible)) {
    const copy = light.clone();
    const centerInOffice = worldPosition.clone().add(sphere.center);
    copy.position.sub(centerInOffice);
    copy.castShadow = false;
    if (light.target) {
      copy.target = light.target.clone();
      copy.target.position.sub(centerInOffice);
      scene.add(copy.target);
    }
    scene.add(copy);
  }
  return { scene, camera, sphere, fit };
}

export function createInspection(object, canvas, office, aspect, onChange = () => {}) {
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
  controls.enableDamping = true;
  controls.dampingFactor = 0.14;
  controls.addEventListener('start', onChange);
  controls.addEventListener('change', onChange);
  controls.minDistance = Math.max(sphere.radius * 0.6, 0.05);
  controls.maxDistance = Math.max(fit * 4, 1);
  const inspectionDistance = camera.position.length();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const view = canvas.parentElement;
  let active = false;
  let opacity = reducedMotion ? 1 : 0;
  let exitDistance = inspectionDistance * 1.16;
  let needsFrame = true;
  if (!reducedMotion) camera.position.multiplyScalar(1.16);
  controls.update();
  return {
    scene, camera,
    setActive(value) {
      if (value && !active) exitDistance = inspectionDistance;
      else if (!value && active) exitDistance = camera.position.length() * 1.16;
      active = value;
      view.classList.toggle('is-visible', value);
    },
    resize(newAspect) {
      camera.aspect = newAspect;
      camera.updateProjectionMatrix();
      viewerRenderer.setSize(window.innerWidth, window.innerHeight, false);
      viewerComposer.setSize(window.innerWidth, window.innerHeight);
    },
    render(delta = 0) {
      let transitioning = false;
      if (!reducedMotion) {
        const amount = 1 - Math.exp(-24 * Math.max(delta, 0));
        const next = active ? opacity + (1 - opacity) * amount : opacity * (1 - amount);
        opacity = Math.abs(next - (active ? 1 : 0)) < 0.005 ? (active ? 1 : 0) : next;
        transitioning = active ? opacity < 1 : opacity > 0;
        if (transitioning) {
          const destination = active ? inspectionDistance : exitDistance;
          const currentDistance = camera.position.length();
          const nextDistance = currentDistance + (destination - currentDistance) * amount;
          if (currentDistance > 0) camera.position.multiplyScalar(nextDistance / currentDistance);
        }
      } else if (!active) {
        opacity = 0;
      }
      const controlsMoving = controls.update();
      viewerComposer.render();
      needsFrame = transitioning || controlsMoving;
      return !active && opacity === 0;
    },
    get needsFrame() { return needsFrame; },
    dispose() {
      controls.dispose();
      view.classList.remove('is-visible');
      // Release references held by the reused composer and renderer.
      viewerPass.scene = emptyScene;
      viewerPass.camera = emptyCamera;
      viewerRenderer.renderLists.dispose();
    },
  };
}
