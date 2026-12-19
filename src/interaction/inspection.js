import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createInspection(object, canvas, environment, aspect) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x25272c);
  scene.environment = environment;

  const model = object.clone(true);
  model.visible = true;
  model.position.set(0, 0, 0);
  model.quaternion.identity();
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
  scene.add(new THREE.HemisphereLight(0xffead4, 0xc8d1e0, 1.2));
  const light = new THREE.DirectionalLight(0xffe3c0, 2);
  light.position.set(2, 4, 3);
  scene.add(light);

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
    },
    dispose() { controls.dispose(); },
  };
}
