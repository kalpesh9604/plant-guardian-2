const { test, expect, login, API } = require("./fixtures.cjs");
test("Plant commands preview, cancel and confirm owner-scoped changes", async ({ page, seed, request }) => {
  await login(page, seed);
  await page.getByRole("button", { name: "AI Assistant", exact: true }).click();
  await page.getByRole("textbox", { name: "Plant command", exact: true }).fill("Rename QA Pothos to Office pothos");
  await page.getByRole("button", { name: "Preview command" }).click();
  await expect(page.getByText("Rename QA Pothos to Office pothos?")).toBeVisible();
  const headers = { Authorization: `Bearer ${seed.token}` };
  const plant = async () => (await (await request.get(`${API}/api/plants/${seed.plant}`, { headers })).json()).plant;
  expect((await plant()).name).toBe("QA Pothos");
  await page.getByRole("button", { name: "Cancel command" }).click();
  expect((await plant()).name).toBe("QA Pothos");
  await page.getByRole("button", { name: "Preview command" }).click();
  await page.getByRole("button", { name: "Confirm command" }).click();
  await expect(page.getByText("Plant nickname updated.")).toBeVisible();
  expect((await plant()).name).toBe("Office pothos");
  await page.getByRole("textbox", { name: "Plant command", exact: true }).fill("Record that I watered Office pothos today");
  await page.getByRole("button", { name: "Preview command" }).click();
  await page.getByRole("button", { name: "Confirm command" }).click();
  await expect(page.getByText("Watering recorded for Office pothos.")).toBeVisible();
  expect((await plant()).last_watered_at).toBeTruthy();
});

test("Plant commands explain saved evidence and filter balcony suggestions", async ({ page, seed }) => {
  await login(page, seed);
  await page.getByRole("button", { name: "AI Assistant", exact: true }).click();
  const command = page.getByRole("textbox", { name: "Plant command", exact: true });
  await command.fill("Explain why QA Pothos leaves look different");
  await page.getByRole("button", { name: "Preview command" }).click();
  await expect(page.getByText(/Unusual recorded air temperature/)).toBeVisible();
  await command.fill("Find plants suitable for my balcony");
  await page.getByRole("button", { name: "Preview command" }).click();
  await page.getByRole("combobox", { name: "Balcony light" }).selectOption("direct");
  await page.getByRole("button", { name: "Find matching profiles" }).click();
  await expect(page.getByText(/Aloe vera · Suitable for sun/)).toBeVisible();
});
