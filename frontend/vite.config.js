import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/fhir': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      // The ordering screen posts CDS Hooks requests here; without it the tab 404s under `npm run dev`.
      '/cds-services': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      }
    }
  },
  worker: {
    format: 'es',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  }
});
