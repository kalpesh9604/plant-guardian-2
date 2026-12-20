const { defineConfig, devices } = require("@playwright/test");
const path = require("node:path");
if (!process.env.PLANT_QA_RUN_ID) throw new Error("Run through npm run test:browser.");
const root = path.resolve(__dirname, "..");
const results = path.join(root, "qa-results", process.env.PLANT_QA_RUN_ID);
module.exports = defineConfig({
  testDir: path.join(__dirname, "tests"),
  timeout: 30000,
  expect: { timeout: 7000 },
  fullyParallel: true,
  workers: 2,
  retries: 0,
  outputDir: path.join(results, "artifacts"),
  reporter: [
    ["list"],
    ["html", { outputFolder: path.join(results, "html"), open: "never" }],
    ["json", { outputFile: path.join(results, "results.json") }]
  ],
  use: {
    baseURL: "http://127.0.0.1:5189",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    serviceWorkers: "block"
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    { command: "node qa/server.cjs", cwd: root, url: "http://127.0.0.1:5119/__qa/health",
      reuseExistingServer: false, timeout: 30000 },
    { command: "node node_modules/vite/bin/vite.js --config qa/vite.config.mjs --host 127.0.0.1 --port 5189 --strictPort",
      cwd: root, url: "http://127.0.0.1:5189", reuseExistingServer: false, timeout: 30000 }
  ]
});
