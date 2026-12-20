const { test, expect, login, openView } = require("./fixtures.cjs");
test("Placement review saves recorded comparisons and reloads them", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Environment planning");
  await page.getByLabel("Location name").fill("East window");
  await page.getByRole("combobox", { name: "Light", exact: true }).selectOption("bright_indirect");
  await page.getByRole("spinbutton", { name: "Temperature °C", exact: true }).fill("22");
  await page.getByLabel("Minimum temperature °C").fill("18");
  await page.getByLabel("Maximum temperature °C").fill("25");
  await page.getByRole("button", { name: "Save placement comparison" }).click();
  await expect(page.getByText("East window · 2/2 assessed matches")).toBeVisible();
  await page.reload(); await openView(page, "Environment planning");
  await expect(page.getByText("East window · 2/2 assessed matches")).toBeVisible();
});
