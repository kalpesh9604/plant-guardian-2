const { test, expect, login } = require("./fixtures.cjs");
const fs=require("node:fs/promises");
const path=require("node:path");

test("Real dataset browser checks ownership and reviews local leaf annotations", async ({ page,seed }) => {
  await login(page,seed);
  await page.getByRole("button",{name:"Plant Intelligence",exact:true}).click();
  await page.getByRole("button",{name:"Vision workspace",exact:true}).click();
  await page.getByRole("button",{name:"Validation workspace"}).click();
  await page.getByRole("button",{name:"Real dataset",exact:true}).click();
  const folder=path.resolve(__dirname,"../../vision-evaluation/real-v2-2");
  await page.getByLabel("Open real dataset folder").setInputFiles(folder);
  await expect(page.getByText("160 photos · 8 source-labeled species")).toBeVisible();
  await page.getByPlaceholder("Pseudonymous ID").fill("reviewer-one");
  const editor=page.locator(".vision-pane").filter({has:page.getByRole("heading",{name:/Leaf annotation/})});
  await editor.getByRole("button",{name:"Add leaf region"}).click();
  const canvas=editor.getByLabel("Real dataset image canvas"), box=await canvas.boundingBox();
  await canvas.click({position:{x:box.width*.5,y:box.height*.5}});
  await editor.getByRole("button",{name:"Paint damage"}).click();
  await canvas.click({position:{x:box.width*.5,y:box.height*.5}});
  await editor.getByLabel(/I independently reviewed/).check();
  const event=page.waitForEvent("download");
  await editor.getByRole("button",{name:"Download blind annotation"}).click();
  const first=JSON.parse(await fs.readFile(await (await event).path(),"utf8"));
  expect(first.instances).toHaveLength(1);
  await page.getByPlaceholder("Pseudonymous ID").fill("reviewer-two");
  const file=r => ({name:"annotation.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(r))});
  await editor.getByLabel("Resume own annotation").setInputFiles(file(first));
  await expect(editor.getByRole("alert")).toContainText("original annotator");
  await page.getByPlaceholder("Pseudonymous ID").fill("reviewer-judge");
  await page.getByLabel("Annotation role").filter({visible:true}).selectOption("adjudicator");
  const second={...first,annotation:{...first.annotation,id:"reviewer-two"}};
  await editor.getByLabel("Open two blind annotations").setInputFiles([
    {...file(first),name:"first.json"},{...file(second),name:"second.json"}]);
  await editor.getByRole("button",{name:"Compare reviewers"}).click();
  await expect(editor.getByText(/Agreement · foreground IoU/)).toBeVisible();
  await editor.getByLabel(/I reviewed both annotations/).check();
  const finalEvent=page.waitForEvent("download");
  await editor.getByRole("button",{name:"Download adjudicated final"}).click();
  const final=JSON.parse(await fs.readFile(await (await finalEvent).path(),"utf8"));
  expect(final.review.annotators).toEqual(["reviewer-one","reviewer-two"]);
  await expect(page.getByText(/adjudicated 1/)).toBeVisible();

  // Simulated masks exercise reporting only. They are never written to the dataset.
  const registry=JSON.parse(await fs.readFile(path.join(folder,"manifest.json"),"utf8"));
  const heldOut=registry.cases.find(c => c.split === "final");
  const { reviewRealAnnotations }=await import("../../src/services/realVisionDataset.js");
  const mockForEntry=r => ({...r,imageId:heldOut.id,sourceSha256:heldOut.sha256,split:heldOut.split});
  const simulated=reviewRealAnnotations(mockForEntry(first),mockForEntry(second),heldOut,
    mockForEntry({...first,annotation:{...first.annotation,id:"reviewer-judge",role:"adjudicator"}})).final;
  await page.getByLabel("Import annotation files").setInputFiles(file(simulated));
  await page.getByRole("combobox",{name:"Dataset image",exact:true}).selectOption(heldOut.id);
  await page.getByRole("button",{name:"Evaluate held-out finals"}).click();
  await expect(page.getByText(/1 scored · mean IoU/)).toBeVisible();
  await page.getByLabel("Evaluation view").selectOption("truth");
  await page.getByLabel("Filter browser to failure cases").check();
  const reportEvent=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export evaluation report"}).click();
  const report=JSON.parse(await fs.readFile(await (await reportEvent).path(),"utf8"));
  expect(report.split).toBe("final");
  expect(report.cases).toHaveLength(1);
});
