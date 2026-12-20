const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const root = path.resolve(__dirname, "..");
const allowed = new Set(["path", "systemroot", "systemdrive", "windir", "comspec", "pathext",
  "temp", "tmp", "userprofile", "localappdata", "appdata", "home", "lang", "ci",
  "programfiles", "programfiles(x86)", "processor_architecture", "os", "number_of_processors"]);
const safeEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
const env = {
  ...safeEnv,
  PLANT_QA_RUN_ID: `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`,
  PLAYWRIGHT_BROWSERS_PATH: path.join(root, ".cache", "ms-playwright")
};
const result = spawnSync(process.execPath, [
  require.resolve("@playwright/test/cli"), "test", "--config", path.join(__dirname, "playwright.config.cjs"),
  ...process.argv.slice(2)
], { cwd: root, env, stdio: "inherit" });
process.exit(result.status ?? 1);
