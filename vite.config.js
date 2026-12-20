import { defineConfig } from 'vite';
import { cpSync, readFileSync, statSync } from 'node:fs';
import { basename, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const additionalTextureAssets = [
  'EveningSky/EveningSkyHDRI022B_1K_HDR.exr',
  'Metal030/Metal030_1K-PNG_Metalness.png',
];

function glbTextureUris(glbPath) {
  const glb = readFileSync(glbPath);
  if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error('Invalid game.glb header');
  const jsonLength = glb.readUInt32LE(12);
  const document = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength));
  return new Set([
    ...document.images.map((image) => image.uri).filter(Boolean)
      .map((uri) => decodeURIComponent(uri).replaceAll('\\', '/').replace(/^Textures\//, '')),
    ...additionalTextureAssets,
  ]);
}

export default defineConfig(({ command, mode }) => ({
  base: command === 'build' || mode === 'production' ? '/LIS51PubMat/' : '/',
  build: { copyPublicDir: false },
  plugins: [{
    name: 'copy-public-assets-without-blender-sources',
    apply: 'build',
    closeBundle() {
      const publicDir = resolve(projectRoot, 'public');
      const outputDir = resolve(projectRoot, 'dist');
      const textureDir = resolve(publicDir, 'assets/Textures');
      const usedTextures = glbTextureUris(resolve(publicDir, 'assets/game.glb'));
      cpSync(publicDir, outputDir, {
        recursive: true,
        filter(source) {
          const name = basename(source).toLowerCase();
          if (name === 'game.blend' || name === 'game.blend1') return false;
          const texturePath = relative(textureDir, source);
          if (!texturePath) return true;
          if (texturePath !== '..' && !texturePath.startsWith(`..${sep}`)) {
            const normalizedTexturePath = texturePath.split(sep).join('/');
            if (statSync(source).isDirectory()) {
              return [...usedTextures].some((uri) => uri.startsWith(`${normalizedTexturePath}/`));
            }
            return usedTextures.has(normalizedTexturePath);
          }
          return true;
        },
      });
    },
  }],
}));
