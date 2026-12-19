import * as THREE from 'three';

// The door spans z=1 to 1.75 on the office's x=-1.75 wall.
// Its midpoint is measured from the fixed camera at (0, 1.5, 0.5).
export function horizontalLookLimit(camera) {
  const doorBearing = Math.atan2(1.75, -(1.375 - 0.5));
  const halfHorizontalFov = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  return Math.max(0, doorBearing - halfHorizontalFov);
}

export function createCameraLook(camera, canvas) {
  const initial = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  const target = new THREE.Euler(initial.x, initial.y, 0, 'YXZ');
  const rotation = new THREE.Quaternion();
  let enabled = true;
  let pointerX = 0;

  function onMove(event) {
    if (!enabled || event.pointerType === 'touch') return;
    const bounds = canvas.getBoundingClientRect();
    const x = THREE.MathUtils.clamp((event.clientX - bounds.left) / bounds.width * 2 - 1, -1, 1);
    const y = THREE.MathUtils.clamp((event.clientY - bounds.top) / bounds.height * 2 - 1, -1, 1);
    pointerX = x;
    target.y = initial.y - pointerX * horizontalLookLimit(camera);
    target.x = THREE.MathUtils.clamp(
      initial.x - y * THREE.MathUtils.degToRad(y > 0 ? 75 : 45),
      THREE.MathUtils.degToRad(-75), THREE.MathUtils.degToRad(45),
    );
  }

  canvas.addEventListener('pointermove', onMove);
  return {
    setEnabled(value) {
      enabled = value;
      if (!value) target.setFromQuaternion(camera.quaternion, 'YXZ');
    },
    update(delta) {
      if (!enabled) return;
      target.y = initial.y - pointerX * horizontalLookLimit(camera);
      rotation.setFromEuler(target);
      camera.quaternion.slerp(rotation, 1 - Math.exp(-12 * delta));
    },
  };
}
