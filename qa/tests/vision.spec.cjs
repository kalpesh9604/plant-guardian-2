const { test, expect, login } = require("./fixtures.cjs");
const fs = require("node:fs/promises");

async function imageFile(page, kind) {
  const data = await page.evaluate(kind => {
    const canvas = document.createElement("canvas"); canvas.width = 64; canvas.height = 48;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = kind === "mask" ? "#000" : kind === "dark" ? "#101010" : "#b8b3aa";
    ctx.fillRect(0, 0, 64, 48);
    ctx.fillStyle = kind === "mask" ? "#fff" : kind === "dark" ? "#092408" : "#268c30";
    if (kind === "mask") { ctx.fillRect(12, 10, 22, 28); return canvas.toDataURL("image/png").split(",")[1]; }
    if (kind === "overlap") {
      ctx.beginPath(); ctx.ellipse(25, 24, 16, 17, 0, 0, Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(42, 24, 15, 15, 0, 0, Math.PI*2); ctx.fill();
      return canvas.toDataURL("image/png").split(",")[1];
    }
    ctx.beginPath(); ctx.ellipse(23, 24, 12, 17, 0, 0, Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(49, 24, 8, 12, 0, 0, Math.PI*2); ctx.fill();
    return canvas.toDataURL("image/png").split(",")[1];
  }, kind);
  return { name: kind + ".png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}
async function openVision(page, seed) {
  await login(page, seed);
  await page.getByRole("button", { name: "Plant Intelligence", exact: true }).click();
  await page.getByRole("button", { name: "Vision workspace", exact: true }).click();
}

test("Vision workspace segments, corrects, compares and exports local images", async ({ page, seed }) => {
  await openVision(page, seed);
  const earlier = page.getByRole("region", { name: "Earlier image" });
  const later = page.getByRole("region", { name: "Later image" });
  const image = await imageFile(page, "normal");
  await earlier.getByLabel("Open local image").setInputFiles(image);
  await later.getByLabel("Open local image").setInputFiles(image);
  await expect(earlier.getByText(/2 connected regions/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Selected region comparison" })).toBeVisible();
  await earlier.getByRole("button", { name: "Erase mask" }).click();
  const canvas = earlier.locator("canvas");
  await canvas.focus(); await page.keyboard.press("Space");
  await expect(earlier.getByText(/Review priority · Manually edited/)).toBeVisible();
  await earlier.getByRole("button", { name: "Undo stroke" }).click();
  await earlier.getByRole("button", { name: "Retry automatic mask" }).click();
  await earlier.getByLabel("Import corrected binary mask").setInputFiles(await imageFile(page, "mask"));
  await expect(earlier.getByText(/Review priority · Manually edited/)).toBeVisible();
  await earlier.getByText("Export evaluation case").click();
  await earlier.getByLabel("Case ID").fill("browser-test");
  await earlier.getByLabel("Image provenance").fill("Generated test image");
  await earlier.getByLabel("License or permission").fill("Local test fixture");
  await earlier.getByLabel("Lighting, background and overlap").fill("Even light, neutral background");
  await earlier.getByLabel("I have permission").check();
  await earlier.getByLabel("I manually verified").check();
  const download = page.waitForEvent("download");
  await earlier.getByRole("button", { name: "Download case JSON" }).click();
  const record = JSON.parse(await fs.readFile(await (await download).path(), "utf8"));
  expect(record.metadata.manuallyReviewed).toBe(true);
  expect(record.width).toBe(64);
});

test("Touching regions can be split with two user-selected points", async ({ page, seed }) => {
  await openVision(page, seed);
  const earlier = page.getByRole("region", { name: "Earlier image" });
  await earlier.getByLabel("Open local image").setInputFiles(await imageFile(page, "overlap"));
  await expect(earlier.getByText(/1 connected regions/)).toBeVisible();
  await earlier.getByRole("button", { name: "Split region" }).click();
  const canvas = earlier.locator("canvas"), box = await canvas.boundingBox();
  await canvas.click({ position: { x: box.width * .35, y: box.height * .5 } });
  await canvas.click({ position: { x: box.width * .67, y: box.height * .5 } });
  await expect(earlier.getByText(/2 selected regions/)).toBeVisible();
  await earlier.getByRole("button", { name: "Undo stroke" }).click();
  await expect(earlier.getByText(/1 connected regions/)).toBeVisible();
});

test("Vision workspace handles invalid images, dark scenes and invalid masks", async ({ page, seed }) => {
  await openVision(page, seed);
  const earlier = page.getByRole("region", { name: "Earlier image" });
  await earlier.getByLabel("Open local image").setInputFiles({ name: "bad.png", mimeType: "image/png", buffer: Buffer.from("bad") });
  await expect(earlier.getByRole("alert")).toContainText("could not be decoded");
  await earlier.getByLabel("Open local image").setInputFiles(await imageFile(page, "dark"));
  await expect(earlier.getByText("Low exposure", { exact:true })).toBeVisible();
  await expect(earlier.getByText("Low exposure adjustment applied; inspect the mask")).toBeVisible();
  await earlier.getByLabel("Import corrected binary mask").setInputFiles(await imageFile(page, "normal"));
  await expect(earlier.getByRole("alert")).toContainText("only opaque black and white");
  await expect(earlier.getByText(/Review priority · High/)).toBeVisible();
});

test("Blind annotation, adjudication and evaluation remain local", async ({ page, seed }) => {
  await openVision(page, seed);
  await page.getByRole("button", { name: "Validation workspace" }).click();
  const { syntheticCase } = await import("../../vision-evaluation/fixtures.mjs");
  const manifest = require("../../vision-evaluation/manifest.json");
  const fixture = syntheticCase(manifest.cases[0], manifest);
  const categories = { lighting:"even", background:"neutral", overlap:"none", angle:"front", quality:"clear" };
  const image = { format:"plant-vision-image-v1", width:fixture.width, height:fixture.height, rgba:fixture.rgba,
    metadata:{ ...fixture.metadata, sourceType:"user_provided", categories } };
  const file = record => ({ name:"fixture.json", mimeType:"application/json", buffer:Buffer.from(JSON.stringify(record)) });
  const desk = page.locator(".vision-pane").filter({ has:page.getByRole("heading", { name:"Independent annotation" }) });
  await desk.getByLabel("Open case for blind annotation").setInputFiles(file(image));
  await expect(desk.getByLabel(/Annotation canvas/)).toBeVisible();
  const annotations = [];
  for (const id of ["blind-one", "blind-two"]) {
    await desk.getByLabel("Annotator ID").fill(id);
    await desk.getByLabel(/Annotation canvas/).focus();
    await page.keyboard.press("Space");
    await desk.getByLabel("I have permission to use this image.").check();
    await desk.getByLabel(/I independently annotated/).check();
    const event = page.waitForEvent("download");
    await desk.getByRole("button", { name:"Download annotation" }).click();
    annotations.push(JSON.parse(await fs.readFile(await (await event).path(), "utf8")));
    if (id === "blind-one") await desk.getByLabel("Open case for blind annotation").setInputFiles(file(image));
  }
  await desk.getByLabel("Annotation role").selectOption("adjudicator");
  await desk.getByLabel("Open two independent annotations").setInputFiles(annotations.map((a,i) => ({ ...file(a), name:"annotation"+i+".json" })));
  await desk.getByRole("button", { name:"Compare annotations" }).click();
  await expect(desk.getByText(/Green is agreement/)).toBeVisible();
  await desk.getByLabel("Annotator ID").fill("judge-one");
  await desk.getByLabel("I have permission to use this image.").check();
  await desk.getByLabel(/I independently adjudicated/).check();
  const event = page.waitForEvent("download");
  await desk.getByRole("button", { name:"Download annotation" }).click();
  const adjudicated = JSON.parse(await fs.readFile(await (await event).path(), "utf8"));
  const { checkAnnotations } = await import("../../src/services/visionValidation.js");
  const final = checkAnnotations(...annotations, adjudicated).finalCase;
  const evaluation = page.locator(".vision-pane").filter({ has:page.getByRole("heading", { name:"Segmentation evaluation" }) });
  await evaluation.getByLabel("Open evaluation cases").setInputFiles(file(final));
  await expect(evaluation.getByText(/Current · IoU/)).toBeVisible();
  await expect(evaluation.getByLabel("Comparison")).toBeVisible();
  await evaluation.getByLabel(/Show failures only/).check();
  await expect(evaluation.getByText(/Current · IoU/)).toBeVisible();
});
