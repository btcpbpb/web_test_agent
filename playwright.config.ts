import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  expect: {
    timeout: 10_000
  },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  outputDir: "test-results/playwright/artifacts",
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-results/playwright/html-report", open: "never" }],
    ["json", { outputFile: "test-results/playwright/results.json" }]
  ],
  use: {
    baseURL: process.env.WEB_TEST_BASE_URL,
    storageState: process.env.WEB_TEST_STORAGE_STATE || undefined,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure"
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] }
    }
  ]
});
