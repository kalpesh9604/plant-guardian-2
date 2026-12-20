const { test, expect, login, openView } = require("./fixtures.cjs");

test("Plant passport prints independently of the full report", async ({ page, seed }) => {
  await page.addInitScript(() => { window.print = () => { window.__qaPrinted = true; }; });
  await login(page, seed); await openView(page, "Reports");
  await page.getByRole("button", { name: "Print plant passport" }).click();
  expect(await page.evaluate(() => window.__qaPrinted)).toBe(true);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".plant-passport")).toHaveCSS("visibility", "visible");
  await expect(page.locator(".intelligence-report")).toHaveCSS("display", "none");
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator(".print-passport")).toHaveCount(0);
});

test("Care calendar filters reminders and navigates weeks", async ({ page, seed }) => {
  await login(page, seed);
  await page.getByRole("button", { name: "Reminders", exact: true }).click();
  const calendar = page.getByRole("region", { name: "Care calendar" });
  await expect(calendar).toBeVisible();
  const day = calendar.locator(".care-calendar-days button").first();
  await day.click();
  await expect(day).toHaveAttribute("aria-pressed", "true");
  await calendar.getByRole("button", { name: "Show all reminders" }).click();
  await expect(day).toHaveAttribute("aria-pressed", "false");
  const previousLabel = await day.getAttribute("aria-label");
  await calendar.getByRole("button", { name: "Next week" }).click();
  await expect(day).not.toHaveAttribute("aria-label", previousLabel);
  await calendar.getByRole("button", { name: "Previous week" }).click();
  await expect(day).toHaveAttribute("aria-label", previousLabel);
});

test("Plant cards retain accessible selection and editing controls", async ({ page, seed }) => {
  await login(page, seed);
  await page.getByRole("button", { name: "My Plants", exact: true }).click();
  const card = page.locator(".botanical-card").filter({ hasText: "QA Pothos" });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Edit QA Pothos" }).click();
  await expect(page.getByRole("heading", { name: "Edit plant" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("Botanical families filter sourced profiles and show pet safety references", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Botanical discovery");
  await page.getByRole("navigation", { name: "Explore plant families" }).getByRole("button", { name: "Crassulaceae" }).click();
  await expect(page.getByRole("heading", { name: "Crassula ovata · Jade plant" })).toBeVisible();
  await expect(page.getByRole("link", { name: "ASPCA" })).toHaveAttribute("href", /aspca\.org/);
  await page.getByText("Botanical glossary").click();
  await expect(page.getByText("A taxonomic group containing related genera.")).toBeVisible();
});

test("Digital twin opens the saved visual history comparison", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Digital twin");
  await expect(page.getByRole("heading", { name: "Visual history" })).toBeVisible();
  await expect(page.getByAltText("Saved plant appearance")).toHaveCount(2);
  await page.getByRole("button", { name: "Compare saved photos" }).click();
  await expect(page.getByRole("heading", { name: "Visual growth comparison" })).toBeVisible();
});

test("Collection summary exports the displayed record analysis", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Collection intelligence");
  await expect(page.getByRole("heading", { name: "Documented diversity" })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export collection summary" }).click();
  expect((await download).suggestedFilename()).toBe("plant-collection-summary.json");
});
