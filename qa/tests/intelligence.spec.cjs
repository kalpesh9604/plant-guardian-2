const { test, expect, login, openView } = require("./fixtures.cjs");
const fs = require("node:fs/promises");

test("Digital Twin displays dated evidence and changes", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Digital twin");
  await expect(page.getByRole("heading", { name: /QA Pothos · recorded state/ })).toBeVisible();
  await expect(page.getByText(/20 °C \(measured\) → 35 °C \(measured\)/)).toBeVisible();
  await expect(page.getByText(/2025-02-06/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Missing information" })).toBeVisible();
});

test("Visual Growth compares selected regions and persists notes", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Visual growth");
  await page.getByLabel("Earlier photo").selectOption(String(seed.photos[0]));
  await page.getByLabel("Later photo").selectOption(String(seed.photos[1]));
  await page.getByRole("button", { name: "Compare photos" }).click();
  await expect(page.getByRole("heading", { name: "Whole-frame color report" })).toBeVisible();
  await page.getByText("Compare selected leaf regions").click();
  await page.getByRole("button", { name: "Compare selected regions" }).click();
  await expect(page.getByText(/Selected regions · green-like 100% → 0%/)).toBeVisible();
  await page.getByLabel("Your visible changes, including damage or growth").fill("Test leaf color changed");
  await page.getByRole("button", { name: "Save comparison to plant memory" }).click();
  await expect(page.getByText("Test leaf color changed")).toBeVisible();
  await page.reload(); await openView(page, "Visual growth");
  await expect(page.getByText("Test leaf color changed")).toBeVisible();
});

test("Relationship Graph saves and filters a source-linked edge", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Relationship graph");
  await page.getByText("Add a source-linked relationship").click();
  await page.getByRole("group", { name: "From" }).getByLabel("Name").fill("Yellow leaves");
  await page.getByRole("group", { name: "To" }).getByLabel("Name").fill("Water stress");
  await page.getByRole("combobox", { name: "Relationship", exact: true }).selectOption("supports");
  await page.getByLabel("Source title").fill("QA source");
  await page.getByLabel("HTTPS source URL").fill("https://example.org/plant");
  await page.getByRole("button", { name: "Save unverified relationship" }).click();
  await expect(page.getByRole("link", { name: /QA source/ })).toHaveAttribute("href", "https://example.org/plant");
  await page.getByLabel("Inspect node").selectOption({ label: "symptom · Yellow leaves" });
  await expect(page.getByText("Yellow leaves · supports · Water stress")).toBeVisible();
});

test("Care Optimizer explains ranked alternatives", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Care strategy and simulations");
  await page.getByRole("group", { name: "Alternative 2" }).getByLabel("Days between watering").fill("2");
  await page.getByRole("button", { name: "Compare alternatives" }).click();
  await expect(page.getByText(/Ranked by budget/)).toBeVisible();
  await expect(page.getByText("1. Plan A")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recorded care context" })).toBeVisible();
  await expect(page.getByText(/visits per week/i).last()).toBeVisible();
});

test("Anomaly Detector explains a comparable measurement change", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Anomaly investigation");
  await expect(page.getByRole("heading", { name: "Unusual recorded air temperature" })).toBeVisible();
  await expect(page.getByText(/Latest 35 °C.*prior median 20/)).toBeVisible();
});

test("Botanical Discovery searches and links sourced profiles", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Botanical discovery");
  await page.getByLabel("Search species, family or care").fill("ZZ plant");
  await page.getByRole("button", { name: "Search sources" }).click();
  await expect(page.getByRole("heading", { name: /Zamioculcas zamiifolia/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /NC State Extension/ }).first()).toHaveAttribute("href", /plants\.ces\.ncsu\.edu/);
});

test("What-If Lab saves, reloads and compares later observations", async ({ page, seed, request }) => {
  await login(page, seed); await openView(page, "Care strategy and simulations");
  const plan = page.getByRole("group", { name: "Alternative 1" });
  await plan.getByLabel("Scenario assumptions").fill("QA hypothetical interval");
  await plan.getByRole("button", { name: "Save hypothetical scenario" }).click();
  await expect(page.getByText("QA hypothetical interval")).toBeVisible();
  const response = await request.post(`http://127.0.0.1:5119/api/memory/plants/${seed.plant}/events`, {
    headers: { Authorization: `Bearer ${seed.token}` },
    data: { record_type: "observation", summary: "QA later observation", occurred_at: new Date(Date.now() + 5000).toISOString() }
  });
  expect(response.status()).toBe(201);
  await page.reload(); await openView(page, "Care strategy and simulations");
  await expect(page.getByText("QA hypothetical interval")).toBeVisible();
  await page.getByRole("button", { name: "Compare with later observations" }).click();
  await expect(page.getByText(/QA later observation/)).toBeVisible();
});

test("Collection Intelligence summarizes the owner's plants", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Collection intelligence");
  await expect(page.getByText("2 plants reviewed.")).toBeVisible();
  await expect(page.getByText(/yellow leaves · QA Pothos, QA Second/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "QA Second" })).toBeVisible();
  await page.getByRole("button", { name: "Explore plant" }).last().click();
  await expect(page.getByRole("heading", { name: "QA Second · recorded state" })).toBeVisible();
});

test("Research Assistant returns a mocked cited answer", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Research assistant");
  await page.getByLabel("Research question").fill("What light does pothos need?");
  await page.getByRole("button", { name: "Ask Gemini with sources" }).click();
  await expect(page.getByText("Pothos prefers bright indirect light [S1].")).toBeVisible();
  await expect(page.getByRole("link", { name: /Epipremnum aureum/ })).toHaveAttribute("href", /plants\.ces\.ncsu\.edu/);
});

for (const [marker, message] of [
  ["QA_TIMEOUT", /could not complete|timed out/i],
  ["QA_UNAVAILABLE", /temporarily unavailable/i],
  ["QA_MALFORMED", /invalid response/i],
  ["QA_MISSING_CITATION", /unverified reference/i]
]) {
  test(`Research handles ${marker}`, async ({ page, seed }) => {
    await login(page, seed); await openView(page, "Research assistant");
    await page.getByLabel("Research question").fill(`Pothos light ${marker}`);
    await page.getByRole("button", { name: "Ask Gemini with sources" }).click();
    await expect(page.getByRole("alert")).toHaveText(message);
    await expect(page.getByText("AI research response")).toHaveCount(0);
  });
}

test("Adaptive Care links recorded evidence and displays review", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Adaptive care");
  await page.getByRole("combobox", { name: "Assessment", exact: true }).selectOption(String(seed.assessmentId));
  await page.getByRole("combobox", { name: "Recommended action" }).selectOption("0");
  await page.getByRole("combobox", { name: "Performed treatment" }).selectOption(String(seed.treatmentId));
  await page.getByRole("combobox", { name: "Reported outcome" }).selectOption(String(seed.outcomeId));
  await page.getByRole("button", { name: "Save evidence link" }).click();
  await expect(page.getByRole("combobox", { name: "Assessment", exact: true })).toHaveValue("");
  await page.getByRole("combobox", { name: "Assessment", exact: true }).selectOption(String(seed.assessmentId));
  await page.getByRole("combobox", { name: "Recommended action" }).selectOption("0");
  await page.getByRole("combobox", { name: "Performed treatment" }).selectOption(String(seed.treatmentId));
  await page.getByRole("combobox", { name: "Reported outcome" }).selectOption(String(seed.secondOutcomeId));
  await page.getByRole("button", { name: "Save evidence link" }).click();
  await expect(page.getByText(/1 improved reports among 2 linked outcomes/)).toBeVisible();
});

test("Resilience Analysis scores clear outcomes and explains exclusions", async ({ page, seed }) => {
  await login(page, seed); await openView(page, "Resilience");
  await expect(page.getByText(/Reported improvement score · 50\/100/)).toBeVisible();
  await expect(page.getByText(/Unclear outcomes are excluded/)).toBeVisible();
});

test("Botanical Report generates printable output", async ({ page, seed }, info) => {
  await page.addInitScript(() => { window.print = () => { window.__qaPrinted = true; }; });
  await login(page, seed); await openView(page, "Reports");
  await expect(page.getByRole("heading", { name: /QA Pothos · botanical report/ })).toBeVisible();
  await page.getByRole("button", { name: "Print or save as PDF" }).click();
  expect(await page.evaluate(() => window.__qaPrinted)).toBe(true);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".intelligence-report")).toHaveCSS("visibility", "visible");
  await expect(page.getByRole("button", { name: "Print or save as PDF", includeHidden: true })).toHaveCSS("visibility", "hidden");
  const pdf = await page.pdf({ path: info.outputPath("botanical-report.pdf"), format: "A4" });
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(1000);
  await info.attach("botanical-report", { path: info.outputPath("botanical-report.pdf"), contentType: "application/pdf" });
  expect((await fs.stat(info.outputPath("botanical-report.pdf"))).size).toBeGreaterThan(1000);
});
