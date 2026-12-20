import * as THREE from 'three';

export function createCameraTransition(camera, { reducedMotion = false } = {}) {
  const destinationPosition = camera.position.clone();
  const destinationQuaternion = camera.quaternion.clone();
  const destinationFov = camera.fov;
  const startPosition = new THREE.Vector3();
  const startQuaternion = new THREE.Quaternion();
  let startFov = destinationFov;
  let elapsed = 0;
  let duration = 0.85;
  let active = false;
  let complete;

  function finish() {
    camera.position.copy(destinationPosition);
    camera.quaternion.copy(destinationQuaternion);
    camera.fov = destinationFov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    active = false;
    const resolve = complete;
    complete = null;
    resolve?.();
  }

  return {
    start(from, seconds = 0.85) {
      if (active) finish();
      return new Promise((resolve) => {
        complete = resolve;
        camera.position.copy(from.position);
        camera.quaternion.copy(from.quaternion);
        startPosition.copy(from.position);
        startQuaternion.copy(from.quaternion);
        startFov = from.fov;
        camera.fov = startFov;
        camera.updateProjectionMatrix();
        elapsed = 0;
        duration = seconds;
        if (reducedMotion || duration <= 0) finish();
        else active = true;
      });
    },
    update(delta) {
      if (!active) return false;
      elapsed = Math.min(elapsed + Math.max(delta, 0), duration);
      const progress = elapsed / duration;
      const eased = progress * progress * (3 - 2 * progress);
      camera.position.lerpVectors(startPosition, destinationPosition, eased);
      camera.quaternion.slerpQuaternions(startQuaternion, destinationQuaternion, eased);
      camera.fov = startFov + (destinationFov - startFov) * eased;
      camera.updateProjectionMatrix();
      if (progress === 1) finish();
      return active;
    },
    cancel() { if (active) finish(); },
    get isActive() { return active; },
    get progress() { return duration > 0 ? elapsed / duration : 1; },
  };
}
