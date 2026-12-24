import { defineConfig, devices } from "@playwright/test";
import { e2eEnv, ORIGIN } from "./env.js";

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./global-setup.js",

  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30000,
  expect: { timeout: 7000 },

  reporter: [["list"], ["html", { open: "never" }]],

  use: {
    baseURL: ORIGIN,
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },

  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],

  webServer: {
    command: "node src/server.js",
    cwd: "../backend",
    url: `${ORIGIN}/health/live`,
    env: e2eEnv(),
    reuseExistingServer: false,
    timeout: 60000
  }
});
