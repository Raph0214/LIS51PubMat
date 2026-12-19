import * as THREE from 'three';

export function createCameraLook(camera, canvas) {
  const initial = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  const target = new THREE.Euler(initial.x, initial.y, 0, 'YXZ');
  const rotation = new THREE.Quaternion();
  let enabled = true;

  function onMove(event) {
    if (!enabled || event.pointerType === 'touch') return;
    const bounds = canvas.getBoundingClientRect();
    const x = THREE.MathUtils.clamp((event.clientX - bounds.left) / bounds.width * 2 - 1, -1, 1);
    const y = THREE.MathUtils.clamp((event.clientY - bounds.top) / bounds.height * 2 - 1, -1, 1);
    target.y = initial.y - x * THREE.MathUtils.degToRad(110);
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
      rotation.setFromEuler(target);
      camera.quaternion.slerp(rotation, 1 - Math.exp(-12 * delta));
    },
  };
}
