// Blender stores collection references as strings on props and exports the
// locator empties as independent nodes. Preserve original glTF names because
// GLTFLoader sanitizes dots in Object3D.name.
function originalName(object) {
  return object.userData.name ?? object.name;
}

function names(value) {
  if (Array.isArray(value)) return value.map(String).map((s) => s.trim()).filter(Boolean);
  return typeof value === 'string' ? value.split(',').map((s) => s.trim()).filter(Boolean) : [];
}

function belongsToGroup(nodeName, group) {
  const bases = [group];
  if (group.endsWith('Locators')) bases.push(group.slice(0, -1));
  return bases.some((base) => {
    if (nodeName === base) return true;
    const suffix = nodeName.slice(base.length);
    return nodeName.startsWith(base) && /^\.\d{3,}$/.test(suffix);
  });
}

export function inspectScene(root) {
  const props = new Map();
  const variants = [];
  const empties = [];
  const warnings = [];
  root.traverse((object) => {
    const data = object.userData;
    if (['environment', 'track', 'context'].includes(data.type)) {
      props.set(originalName(object), object);
    } else if (typeof data.variant === 'string' && typeof data.parent === 'string') {
      variants.push({ object, parent: null });
    } else if (!object.isMesh && !object.isCamera && !object.isLight) {
      empties.push(object);
    }
  });

  const groups = new Map();
  for (const prop of props.values()) {
    for (const group of names(prop.userData.locators)) {
      if (groups.has(group)) continue;
      const members = empties.filter((object) => belongsToGroup(originalName(object), group));
      groups.set(group, members);
      if (!members.length) warnings.push(`No locator nodes found for ${group}`);
    }
  }
  for (const entry of variants) {
    entry.parent = props.get(entry.object.userData.parent) ?? null;
    if (!entry.parent || entry.parent.userData.type !== 'context') {
      warnings.push(`Invalid context parent for ${originalName(entry.object)}`);
    }
  }
  return {
    props, variants, groups, warnings,
    locatorsFor: (prop) => names(prop.userData.locators).map((group) => groups.get(group) ?? []),
  };
}
