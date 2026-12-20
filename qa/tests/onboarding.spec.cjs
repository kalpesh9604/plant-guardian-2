const { test, expect, login, API } = require("./fixtures.cjs");
const photo = { name: "leaf.png", mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII=", "base64") };

test("Onboarding reviews a local profile and saves only after confirmation", async ({ page, seed, request }) => {
  await login(page, seed);
  await page.getByRole("button", { name: "Plant Intelligence", exact: true }).click();
  await page.getByRole("button", { name: "Add a plant", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a plant" });
  await dialog.getByLabel("Plant name or nickname").fill("pothos");
  await dialog.getByRole("button", { name: "Look up name locally" }).click();
  await expect(dialog.getByLabel("Scientific name")).toHaveValue("Epipremnum aureum");
  await dialog.getByLabel("Plant name or nickname").fill("New pothos");
  await dialog.getByLabel("Humidity preferences").fill("Not measured");
  const headers = { Authorization: `Bearer ${seed.token}` };
  const before = await (await request.get(API + "/api/plants", { headers })).json();
  expect(before.plants.some(p => p.name === "New pothos")).toBeFalsy();
  await dialog.getByRole("button", { name: "Confirm and save plant" }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Plant Intelligence", exact: true }).click();
  await page.getByRole("combobox", { name: "Plant", exact: true }).selectOption({ label: "New pothos" });
  await expect(page.getByRole("heading", { name: "Botanical profile" })).toBeVisible();
  await expect(page.getByText("Not measured")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Plant Intelligence", exact: true }).click();
  await page.getByRole("combobox", { name: "Plant", exact: true }).selectOption({ label: "New pothos" });
  await expect(page.getByRole("heading", { name: "Botanical profile" })).toBeVisible();
});

test("Photo onboarding requires consent and uses the mocked identifier", async ({ page, seed, request }) => {
  const headers = { Authorization: `Bearer ${seed.token}` };
  expect((await request.put(API + "/api/privacy/consents/gemini_image", { headers, data: { enabled: true } })).ok()).toBeTruthy();
  await login(page, seed);
  await page.getByRole("button", { name: "Plant Intelligence", exact: true }).click();
  await page.getByRole("button", { name: "Add a plant", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add a plant" });
  await dialog.getByLabel("Plant or label photos").setInputFiles(photo);
  await expect(dialog.getByRole("button", { name: "Identify photos" })).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Identify photos" }).click();
  await expect(dialog.getByText(/Mock visible leaf clues/)).toBeVisible();
  await expect(dialog.getByLabel("Scientific name")).toHaveValue("Epipremnum aureum");
  await dialog.getByRole("button", { name: "Confirm and save plant" }).click();
  await expect(dialog).toHaveCount(0);
});
