import * as THREE from 'three';

// The door spans z=1 to 1.75 on the wall at x=-1.75.
export function horizontalLookLimit(camera) {
  const doorBearing = Math.atan2(1.75, -(1.375 - 0.5));
  const halfHorizontalFov = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  return Math.max(0, doorBearing - halfHorizontalFov);
}

export function createCameraLook(camera) {
  const initialQuaternion = camera.quaternion.clone();
  const initial = new THREE.Euler().setFromQuaternion(initialQuaternion, 'YXZ');
  const rotation = new THREE.Euler(initial.x, initial.y, 0, 'YXZ');
  const target = rotation.clone();
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let enabled = true;

  return {
    setEnabled(value) { enabled = value; },
    reset() {
      rotation.copy(initial);
      target.copy(initial);
      camera.quaternion.copy(initialQuaternion);
      camera.updateMatrixWorld();
      enabled = true;
    },
    resize() {
      const limit = horizontalLookLimit(camera);
      target.y = THREE.MathUtils.clamp(target.y, initial.y - limit, initial.y + limit);
      rotation.y = THREE.MathUtils.clamp(rotation.y, initial.y - limit, initial.y + limit);
      camera.quaternion.setFromEuler(rotation);
    },
    update(delta) {
      const amount = reducedMotion ? 1 : 1 - Math.exp(-24 * Math.min(delta, 0.05));
      rotation.x += (target.x - rotation.x) * amount;
      rotation.y += (target.y - rotation.y) * amount;
      const moving = Math.abs(target.x - rotation.x) + Math.abs(target.y - rotation.y) >= 1e-5;
      if (!moving) rotation.copy(target);
      camera.quaternion.setFromEuler(rotation);
      return moving;
    },
    rotate(dx, dy, width, height) {
      if (!enabled || width <= 0 || height <= 0) return;
      const limit = horizontalLookLimit(camera);
      const horizontalSpan = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
      target.y = THREE.MathUtils.clamp(target.y + dx * horizontalSpan / width, initial.y - limit, initial.y + limit);
      target.x = THREE.MathUtils.clamp(
        target.x + dy * THREE.MathUtils.degToRad(camera.fov) / height,
        THREE.MathUtils.degToRad(-75), THREE.MathUtils.degToRad(45),
      );
    },
  };
}
