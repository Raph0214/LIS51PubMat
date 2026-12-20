import { defineConfig } from 'vite';

export default defineConfig(({ command, mode }) => ({
  base: command === 'build' || mode === 'production' ? '/LIS51PubMat/' : '/',
}));
