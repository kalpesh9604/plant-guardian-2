const { test: base, expect } = require("@playwright/test");
const API = "http://127.0.0.1:5119";
const test = base.extend({
  seed: async ({ request }, use) => {
    const response = await request.post(API + "/__qa/seed", { data: {} });
    expect(response.ok()).toBeTruthy();
    await use(await response.json());
  },
  page: async ({ page }, use, info) => {
    const messages = [], pageErrors = [];
    page.on("console", msg => {
      if (msg.type() === "error" || msg.type() === "warning") messages.push({ type: msg.type(), text: msg.text().slice(0, 1500) });
    });
    page.on("pageerror", error => pageErrors.push(error.message.slice(0, 1500)));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return ["127.0.0.1", "localhost"].includes(url.hostname) ? route.continue() : route.abort();
    });
    await use(page);
    await info.attach("browser-console", {
      body: Buffer.from(JSON.stringify({ messages, pageErrors }, null, 2)), contentType: "application/json"
    });
    if (info.status === "passed") expect(pageErrors, "Unhandled browser errors").toEqual([]);
  }
});
async function login(page, seed) {
  await page.context().setExtraHTTPHeaders({ "X-QA-Client": seed.email });
  await page.goto("/");
  await page.getByLabel("Email address").fill(seed.email);
  await page.getByLabel("Password").fill(seed.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page.getByRole("button", { name: "Plant Intelligence", exact: true })).toBeVisible();
}
async function openView(page, name, empty = false) {
  await page.getByRole("button", { name: "Plant Intelligence", exact: true }).click();
  await page.getByRole("navigation", { name: "Intelligence views" }).getByRole("button", { name, exact: true }).click();
  if (!empty && !["Botanical discovery", "Research assistant", "Collection intelligence"].includes(name)) {
    const plants = page.getByRole("combobox", { name: "Plant", exact: true });
    await expect(plants).toBeVisible();
    await plants.selectOption({ label: "QA Pothos" });
  }
}
module.exports = { test, expect, login, openView, API };
