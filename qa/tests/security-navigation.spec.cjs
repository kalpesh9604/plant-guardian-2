const { test, expect, login, openView, API } = require("./fixtures.cjs");

test("Login, invalid credentials and logout protect the workspace", async ({ page, seed }) => {
  await page.context().setExtraHTTPHeaders({ "X-QA-Client": seed.email });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.getByLabel("Email address").fill(seed.email);
  await page.getByLabel("Password").fill("incorrect-password");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page.getByText(/invalid|incorrect|email or password/i)).toBeVisible();
  await login(page, seed);
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Plant Intelligence" })).toHaveCount(0);
});

test("Protected APIs reject missing tokens and isolate owners", async ({ request, seed }) => {
  const other = await (await request.post(API + "/__qa/seed", { data: {} })).json();
  expect((await request.get(`${API}/api/intelligence/plants/${seed.plant}`)).status()).toBe(401);
  const headers = { Authorization: `Bearer ${other.token}` };
  for (const suffix of ["", "/graph", "/report", "/scenarios", "/care-evidence", "/visual-comparisons"]) {
    expect((await request.get(`${API}/api/intelligence/plants/${seed.plant}${suffix}`, { headers })).status()).toBe(404);
  }
  const collection = await (await request.get(API + "/api/intelligence/collection", { headers })).json();
  expect(collection.entries.map(p => p.plant.id)).not.toContain(seed.plant);
  expect((await request.post(`${API}/api/intelligence/plants/${seed.plant}/visual-comparisons`,
    { headers, data: { beforeId: seed.photos[0], afterId: seed.photos[1], notes: "Foreign" } })).status()).toBe(404);
});

test("Empty workspace and invalid inputs remain safe", async ({ page, request }) => {
  const empty = await (await request.post(API + "/__qa/seed", { data: { empty: true } })).json();
  await login(page, empty); await openView(page, "Digital twin", true);
  await expect(page.getByText("Add a plant to explore its state.")).toBeVisible();
  await openView(page, "Botanical discovery");
  await page.getByLabel("Search species, family or care").fill("zzzzzzzzzzzzzzzz");
  await page.getByRole("button", { name: "Search sources" }).click();
  await expect(page.getByText(/No matching sources/)).toBeVisible();
  const headers = { Authorization: `Bearer ${empty.token}` };
  expect((await request.get(API + "/api/intelligence/research?q=", { headers })).status()).toBe(400);
  expect((await request.get(API + "/api/intelligence/botanical-library?q=" + "a".repeat(201), { headers })).status()).toBe(400);
});

test("Loading and API errors are visible and recover through navigation", async ({ page, seed }) => {
  await login(page, seed);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route(`**/api/intelligence/plants/${seed.plant}`, async route => {
    await held;
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Test service unavailable" }) });
  });
  await page.getByRole("button", { name: "Plant Intelligence", exact: true }).click();
  await expect(page.getByText("Loading recorded evidence…")).toBeVisible();
  release();
  await expect(page.getByRole("alert")).toHaveText("Test service unavailable");
  await page.unroute(`**/api/intelligence/plants/${seed.plant}`);
  await page.getByRole("button", { name: "Relationship graph", exact: true }).click();
  await page.getByRole("button", { name: "Digital twin", exact: true }).click();
  await expect(page.getByRole("heading", { name: /QA Pothos · recorded state/ })).toBeVisible();
});

test("Responsive navigation and all intelligence tabs remain usable", async ({ page, seed }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await login(page, seed);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Plant Intelligence", exact: true }).click();
  const nav = page.getByRole("navigation", { name: "Intelligence views" });
  for (const name of ["Digital twin", "Visual growth", "Vision workspace", "Relationship graph", "Care strategy and simulations",
    "Anomaly investigation", "Botanical discovery", "Research assistant", "Collection intelligence",
    "Adaptive care", "Resilience", "Environment planning", "Reports"]) {
    const button = nav.getByRole("button", { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const dimensions = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
      overflow: [...document.querySelectorAll("main *")].filter(el => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
        .slice(0, 8).map(el => ({ tag: el.tagName, className: String(el.className).slice(0, 80), right: Math.round(el.getBoundingClientRect().right) }))
    }));
    expect(dimensions.scroll, `${name}: ${JSON.stringify(dimensions)}`).toBeLessThanOrEqual(dimensions.width);
  }
});

test("Research consent is required before a provider request", async ({ page, request, seed }) => {
  const headers = { Authorization: `Bearer ${seed.token}` };
  expect((await request.put(API + "/api/privacy/consents/gemini_chat", { headers, data: { enabled: false } })).ok()).toBeTruthy();
  await login(page, seed); await openView(page, "Research assistant");
  await page.getByLabel("Research question").fill("Pothos light");
  await page.getByRole("button", { name: "Ask Gemini with sources" }).click();
  await expect(page.getByRole("alert")).toHaveText(/Enable AI Assistant messages/);
});

test("Workspace navigation opens each page and updates the active item", async ({ page, seed }) => {
  await login(page, seed);
  for (const name of ["Dashboard", "My Plants", "Monitoring", "Plant Intelligence", "AI Insights",
    "AI Assistant", "Irrigation", "Disease Detection", "Reminders", "Settings"]) {
    const item = page.getByRole("button", { name, exact: true });
    await item.click();
    await expect(item).toHaveAttribute("aria-current", "page");
  }
});
