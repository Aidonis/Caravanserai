import { defineConfig, devices } from "@playwright/test";

const vitePort = Number(process.env.VITE_PORT || 5173);
const workerPort = Number(process.env.WORKER_PORT || 8787);
const baseUrl = `http://127.0.0.1:${vitePort}`;

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: `test-results/${vitePort}`,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: baseUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "mobile-9x16",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chromium",
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        launchOptions: {
          args: [
            "--enable-gpu",
            "--enable-webgl",
            "--ignore-gpu-blocklist",
          ],
        },
      },
    },
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chromium",
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          args: [
            "--enable-gpu",
            "--enable-webgl",
            "--ignore-gpu-blocklist",
          ],
        },
      },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: baseUrl,
    reuseExistingServer: !process.env.CI && !process.env.VITE_PORT,
    timeout: 180_000,
    env: {
      VITE_PORT: String(vitePort),
      WORKER_PORT: String(workerPort),
      WRANGLER_PERSIST_TO:
        process.env.WRANGLER_PERSIST_TO || `.wrangler/state-${vitePort}`,
    },
  },
});
