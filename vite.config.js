import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ isSsrBuild }) => ({
  root: 'web',
  // The SSR build (web/ssr-landing.jsx) only needs the JS, not another copy of the public files.
  publicDir: isSsrBuild ? false : 'public',
  plugins: [react()],
  build: isSsrBuild
    ? { outDir: '../dist-ssr', emptyOutDir: true }
    : { outDir: '../dist', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:3000' } },
}));
