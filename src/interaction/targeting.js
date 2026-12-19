import * as THREE from 'three';

function visibleInScene(object) {
  for (let node = object; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

// Resolve the nearest prop ancestor, including meshes inside a prop group.
export function createTargeting(root, props) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const meshes = [];
  function refresh() {
    meshes.length = 0;
    root.traverse((object) => {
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

  return {
    refresh,
    find(camera, position) {
      if (!position) return null;
      camera.updateMatrixWorld();
      root.updateWorldMatrix(true, true);
      raycaster.setFromCamera(pointer.copy(position), camera);
      const hits = raycaster.intersectObjects(meshes.filter(visibleInScene), false);
      if (!hits.length) return null;
      // The closest surface blocks objects behind it, including office walls.
      const prop = propFor(hits[0].object);
      if (!prop) return null;
      return prop.object
        ? { object: prop.object, label: prop.label }
        : { object: prop, label: prop.userData.label };
    },
  };
}
