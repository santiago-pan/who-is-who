import { defineConfig, devices } from '@playwright/test';

// Same port as `npm run dev`: Vite allows one dev server per project, so reuse it when running.
const PORT = 5173;

/**
 * End-to-end tests run against the dev server under the production base path
 * (/who-is-who/). The default suite links two tabs with the local BroadcastChannel
 * transport, so it is deterministic and needs no network. The `@webrtc` smoke test
 * (npm run test:e2e:webrtc) uses real PeerJS/WebRTC and the public signaling service.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  timeout: 45_000,
  use: {
    baseURL: `http://localhost:${PORT}/who-is-who/`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        // Lets two headless browsers on one machine reach each other directly in the
        // @webrtc smoke test (by default Chromium hides local addresses behind mDNS).
        launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] },
      },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/who-is-who/`,
    reuseExistingServer: !process.env.CI,
  },
});
