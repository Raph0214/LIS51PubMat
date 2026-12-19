import * as THREE from 'three';
import { planInvestigation } from './investigation.js';

export function createPropManager(root, catalog, options) {
  const instances = new THREE.Group();
  instances.name = 'Investigation props';
  root.add(instances);
  let current = null;

  function reset() {
    // Plan first so an invalid export leaves the current investigation intact.
    const next = planInvestigation(catalog, options);
    const objects = next.instances.map(({ prop, template, locator, message }) => {
      const object = template.clone(true);
      object.visible = true;
      object.userData = {
        ...prop.object.userData,
        ...object.userData,
        label: prop.label,
        type: prop.type,
        inspectionRotation: template.getWorldQuaternion(new THREE.Quaternion()).toArray(),
        ...(message ? { inspectionMessage: message } : {}),
      };
      return { object, locator };
    });

    instances.clear();
    instances.updateWorldMatrix(true, false);
    const inverseRotation = instances.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const { object, locator } of objects) {
      locator.getWorldPosition(object.position);
      instances.worldToLocal(object.position);
      locator.getWorldQuaternion(object.quaternion).premultiply(inverseRotation);
      instances.add(object);
    }
    instances.updateWorldMatrix(false, true);
    current = next;
    return current;
  }

  return { reset, get current() { return current; } };
}
