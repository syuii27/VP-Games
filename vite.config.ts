import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  plugins: [react()],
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
