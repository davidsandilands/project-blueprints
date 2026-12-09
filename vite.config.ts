import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The Express server in src/server/index.ts mounts Vite as middleware in development
// and serves this build output in production, so the UI and API share one port.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist/client',
    // One bundle is fine for a prototype. About a quarter of it is LaunchPad's icon sprite.
    chunkSizeWarningLimit: 1000,
  },
});
