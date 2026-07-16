import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' → relative asset paths, required so the built app works inside a
// Capacitor native webview (loads from file://, not a server root).
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist' }
});
