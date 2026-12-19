import * as THREE from 'three';

// Resolve the nearest prop ancestor, including meshes inside a prop group.
export function createTargeting(root, props) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const meshes = [];
  function refresh() {
    meshes.length = 0;
    root.updateWorldMatrix(true, true);
    root.traverseVisible((object) => {
      if (object.isMesh) meshes.push(object);
    });
  }
  refresh();

  function propFor(mesh) {
    for (let node = mesh; node && node !== root.parent; node = node.parent) {
      const data = node.userData;
      if (['environment', 'track', 'context'].includes(data.type) && data.label) return node;
      if (data.variant && data.parent) {
        const parent = props.get(data.parent);
        if (parent?.userData.label) return { object: node, label: parent.userData.label };
      }
    }
    return null;
  }

  function find(camera, position) {
    if (!position) return null;
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer.copy(position), camera);
    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return null;
    // The closest surface blocks objects behind it, including office walls.
    const prop = propFor(hits[0].object);
    if (!prop) return null;
    return prop.object
      ? { object: prop.object, label: prop.label }
      : { object: prop, label: prop.userData.label };
  }
  return {
    refresh, find,
    targetPoints(camera) {
      camera.updateMatrixWorld();
      const points = [];
      root.traverseVisible((object) => {
        if (!['environment', 'track', 'context'].includes(object.userData.type) || !object.userData.label) return;
        const center = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()).project(camera);
        if (Math.abs(center.x) > 1 || Math.abs(center.y) > 1 || center.z > 1) return;
        if (find(camera, center)?.object === object) points.push({ x: center.x, y: center.y });
      });
      return points;
    },
  };
}
