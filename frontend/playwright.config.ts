import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: process.env.PLAYWRIGHT_SKIP_WEBSERVER
    ? undefined
    : [
        {
          command: "npm start",
          cwd: "../backend",
          url: "http://127.0.0.1:5000/api/health",
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
          env: {
            NODE_ENV: "test",
            PORT: "5000",
            FRONTEND_URL: "http://127.0.0.1:3000",
          },
        },
        {
          command: "pnpm preview --port 3000 --host 127.0.0.1",
          url: "http://127.0.0.1:3000",
          reuseExistingServer: !process.env.CI,
          timeout: 30_000,
        },
      ],
});
