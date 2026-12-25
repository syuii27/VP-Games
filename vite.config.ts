import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/ws': {
        target: 'http://127.0.0.1:8787',
        ws: true,
      },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[/\\](react|react-dom|scheduler)[/\\]/ },
            { name: 'vendor-three', test: /node_modules[/\\]three[/\\]/ },
          ],
        },
      },
    },
  },
});
