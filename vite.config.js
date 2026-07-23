import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// base './' → relative asset paths, required so the built app works inside a
// Capacitor native webview (loads from file://, not a server root).
// Everything is inlined into a single index.html. For a personal app the loss of
// asset caching is irrelevant, and it means deploying the web version is copying
// one file rather than syncing a folder of hashed assets.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  // publicDir off: the icons in public/ are sources for scripts/icon.py and are
  // inlined as data URIs, so copying them into dist/ would leave stray files
  // beside the single index.html the deploy expects.
  publicDir: false,
  base: './',
  build: { outDir: 'dist' }
});
