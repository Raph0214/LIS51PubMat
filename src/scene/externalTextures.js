import * as THREE from 'three';

// Resolve the exported external image URIs to the project texture files.
export function externalTextures(assetUrl) {
  return (parser) => createExternalTexturePlugin(parser, assetUrl);
}

export function createExternalTexturePlugin(parser, assetUrl, loadImage = (url, manager) => (
  new THREE.TextureLoader(manager).loadAsync(url)
)) {
  const texturesBySourceAndSampler = new Map();
  return {
    name: 'ExternalOfficeTextures',
    loadTexture(index) {
      const definition = parser.json.textures[index];
      const image = parser.json.images[definition.source];
      if (!image?.uri) return null;

      const url = new URL(image.uri, new URL(assetUrl, window.location.href)).href;
      const cacheKey = JSON.stringify([url, definition.sampler ?? null]);
      if (texturesBySourceAndSampler.has(cacheKey)) return texturesBySourceAndSampler.get(cacheKey);

      const texturePromise = loadImage(url, parser.options.manager).then((texture) => {
        const sampler = parser.json.samplers?.[definition.sampler] ?? {};
        const filters = {
          9728: THREE.NearestFilter,
          9729: THREE.LinearFilter,
          9984: THREE.NearestMipmapNearestFilter,
          9985: THREE.LinearMipmapNearestFilter,
          9986: THREE.NearestMipmapLinearFilter,
          9987: THREE.LinearMipmapLinearFilter,
        };
        const wrapping = {
          33071: THREE.ClampToEdgeWrapping,
          33648: THREE.MirroredRepeatWrapping,
          10497: THREE.RepeatWrapping,
        };
        texture.flipY = false;
        texture.magFilter = filters[sampler.magFilter] ?? THREE.LinearFilter;
        texture.minFilter = filters[sampler.minFilter] ?? THREE.LinearMipmapLinearFilter;
        texture.wrapS = wrapping[sampler.wrapS] ?? THREE.RepeatWrapping;
        texture.wrapT = wrapping[sampler.wrapT] ?? THREE.RepeatWrapping;
        parser.associations.set(texture, { textures: index });
        return texture;
      });
      texturesBySourceAndSampler.set(cacheKey, texturePromise);
      return texturePromise;
    },
  };
}
