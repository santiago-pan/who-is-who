import basicSsl from '@vitejs/plugin-basic-ssl';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The game is served from https://games.onepanfamily.com/who-is-who/, so every
// asset URL must resolve under that prefix (never from the domain root).
export const BASE_PATH = '/who-is-who/';

export default defineConfig({
  base: BASE_PATH,
  // VITE_DEV_HTTPS=1 serves the dev server over a self-signed certificate so a
  // phone on the LAN gets a secure context (required by Web Crypto).
  plugins: [react(), ...(process.env.VITE_DEV_HTTPS ? [basicSsl()] : [])],
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
});
