import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Runs the end-to-end suite over the real room relay (../relay, Cloudflare's local
// runtime with real Durable Objects) instead of the in-browser test transport.
//   npm run test:e2e:relay
process.env.E2E_TRANSPORT = 'relay';
const PORT = 5175;
const RELAY_PORT = 8788;

export default defineConfig({
  ...base,
  grepInvert: /@webrtc/,
  use: { ...base.use, baseURL: `http://localhost:${PORT}/who-is-who/` },
  webServer: [
    {
      command: 'npm run dev',
      cwd: '../relay',
      url: `http://localhost:${RELAY_PORT}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: `npx vite --port ${PORT} --strictPort --bypass-lock`,
      env: { VITE_RELAY_URL: `ws://localhost:${RELAY_PORT}` },
      url: `http://localhost:${PORT}/who-is-who/`,
      reuseExistingServer: false,
    },
  ],
});
