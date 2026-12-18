import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    host: true,
  },
  preview: { port: 4173 },
  build: {
    outDir: 'dist',
    // Phaser is big; one vendor chunk keeps app rebuilds small.
    chunkSizeWarningLimit: 2000,
  },
});
