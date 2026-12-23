import { defineConfig } from 'vite';

// Relative base keeps the production build portable (GitHub Pages, sub-folders, or any static host).
export default defineConfig({
  base: './',
  server: {
    host: '0.0.0.0',
    port: 3000,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
  },
});
