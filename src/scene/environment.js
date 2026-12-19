const sources = new WeakMap();

// Keep the CPU-backed sky available to renderers that cannot share GPU probes.
export function registerEnvironmentSource(scene, texture, intensity, rotation) {
  sources.set(scene, { texture, intensity, rotation: rotation.clone() });
}

export function environmentSource(scene) {
  return sources.get(scene);
}
