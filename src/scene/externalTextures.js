import * as THREE from 'three';

// This export contains 1×1 embedded images alongside external texture URIs.
// Prefer the supplied files when a URI is present.
export function externalTextures(assetUrl) {
  return (parser) => ({
    name: 'ExternalOfficeTextures',
    loadTexture(index) {
      const definition = parser.json.textures[index];
      const image = parser.json.images[definition.source];
      if (!image?.uri) return null;

      const url = new URL(image.uri, new URL(assetUrl, window.location.href)).href;
      return new THREE.TextureLoader(parser.options.manager).loadAsync(url).then((texture) => {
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
    },
  });
}
