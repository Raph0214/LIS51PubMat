import * as THREE from 'three';

export function restoreMaterialMaps(root, assetBase) {
  const metals = new Set();
  const visited = new Set();
  root.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!visited.has(material)) {
        visited.add(material);
        restoreBlenderColorAdjustments(material);
      }
      if (material.name.startsWith('Metal030')) metals.add(material);
    }
  });

  // The Blender materials use separate grayscale roughness and metalness
  // images. The export references the roughness image for both channels.
  return new THREE.TextureLoader().loadAsync(
    `${assetBase}Textures/Metal030/Metal030_1K-PNG_Metalness.png`,
  ).then((map) => {
      map.flipY = false;
      map.colorSpace = THREE.NoColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      for (const material of metals) material.metalnessMap = map;
  }).catch((error) => console.error('Metalness map could not be loaded', error));
}

function restoreBlenderColorAdjustments(material) {
  // The glTF export omits Blender's Hue/Saturation/Value nodes.
  if (material.name === 'Plaster001') material.color.multiplyScalar(1.5);
  if (material.name === 'Wood049') material.color.multiplyScalar(2);
  if (material.name === 'Plaster002') material.color.multiplyScalar(0.2);

  const adjustment = material.name === 'Plaster002'
    ? 'diffuseColor.rgb = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) + min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b) - diffuseColor.rgb;'
    : material.name === 'Wood051'
      ? 'diffuseColor.rgb = mix(vec3(max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b)), diffuseColor.rgb, 0.75);'
      : '';
  if (!adjustment) return;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>\n${adjustment}`,
    );
  };
  material.customProgramCacheKey = () => material.name;
}
