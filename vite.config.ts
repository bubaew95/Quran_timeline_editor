import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createApiHandler } from './server/api.mjs';

function timelineApi(): Plugin {
  return {
    name: 'quran-timeline-api',
    configureServer(server) {
      const api = createApiHandler();
      server.middlewares.use(api);
    },
  };
}

export default defineConfig({
  plugins: [react(), timelineApi()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    target: 'es2022',
  },
});
