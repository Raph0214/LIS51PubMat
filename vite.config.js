import { defineConfig } from 'vite';
import { cpSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ command, mode }) => ({
  base: command === 'build' || mode === 'production' ? '/LIS51PubMat/' : '/',
  build: { copyPublicDir: false },
  plugins: [{
    name: 'copy-public-assets-without-blender-sources',
    apply: 'build',
    closeBundle() {
      const publicDir = resolve(projectRoot, 'public');
      const outputDir = resolve(projectRoot, 'dist');
      cpSync(publicDir, outputDir, {
        recursive: true,
        filter(source) {
          const name = basename(source).toLowerCase();
          return name !== 'game.blend' && name !== 'game.blend1';
        },
      });
    },
  }],
}));
