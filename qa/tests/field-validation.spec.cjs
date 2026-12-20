const {test,expect,login}=require("./fixtures.cjs");
const fs=require("node:fs/promises");
const os=require("node:os");
const path=require("node:path");
const {createHash}=require("node:crypto");

// All pixels, reviewer IDs and reviews below are synthetic browser-test fixtures.
async function fixture(page) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"plant-field-qa-"));
  await fs.mkdir(path.join(root,"images"));
  const bytes=Buffer.from(await page.evaluate(()=>{
    const c=document.createElement("canvas"); c.width=64;c.height=48;
    const ctx=c.getContext("2d");ctx.fillStyle="#bdbdbd";ctx.fillRect(0,0,64,48);
    ctx.fillStyle="#38994a";ctx.fillRect(12,10,30,28);
    return c.toDataURL("image/png").split(",")[1];
  }),"base64");
  const c={id:"inat-999999999",photoId:999999999,observationId:999999999,
    file:"images/inat-999999999.png",sha256:createHash("sha256").update(bytes).digest("hex"),
    observerGroup:"b".repeat(64),species:"Synthetic QA fixture",license:"CC0 1.0",
    licenseUrl:"https://creativecommons.org/publicdomain/zero/1.0/",
    source:"https://www.inaturalist.org/photos/999999999",observation:"https://www.inaturalist.org/observations/999999999",
    attribution:"Synthetic test fixture",split:"final",width:64,height:48,annotationWidth:64,annotationHeight:48};
  await fs.writeFile(path.join(root,c.file),bytes);
  await fs.writeFile(path.join(root,"manifest.json"),JSON.stringify({format:"plant-vision-field-registry-v1",
    source:"Synthetic QA fixture, never part of the real dataset",cases:[c]}));
  await fs.writeFile(path.join(root,"split-lock.json"),JSON.stringify({format:"plant-vision-field-split-lock-v1",
    cases:[{id:c.id,sha256:c.sha256,split:c.split,observerGroup:c.observerGroup}]}));
  return root;
}
async function open(page,seed) {
  await login(page,seed);
  if((page.viewportSize()?.width || 1280)<700) await page.getByRole("button",{name:"Open navigation"}).click();
  await page.getByRole("button",{name:"Plant Intelligence",exact:true}).click();
  await page.getByRole("button",{name:"Vision workspace",exact:true}).click();
  await page.getByRole("button",{name:"Validation workspace"}).click();
  await page.getByRole("button",{name:"Field validation",exact:true}).click();
  return page.locator(".field-desk");
}
async function selectRole(desk,role,actor) {
  await desk.getByLabel("Workspace role").selectOption(role);
  await desk.getByLabel("Reviewer ID",{exact:true}).fill(actor);
  await desk.getByLabel("Field dataset gallery").selectOption("inat-999999999");
}
async function review(desk,role,x) {
  await desk.getByRole("button",{name:"Add leaf"}).click();
  const canvas=desk.getByLabel("Field annotation canvas"),box=await canvas.boundingBox();
  await canvas.click({position:{x:box.width*x,y:box.height*.5}});
  await desk.getByLabel("I inspected the entire image.").check();
  await desk.getByLabel("I checked leaf boundaries and missing or overlapping regions.").check();
  await desk.getByLabel("I checked visible damage regions.").check();
  await desk.getByLabel("scene",{exact:true}).selectOption("field");
  await desk.getByLabel("Reviewer notes").fill("Synthetic browser test only");
  if(role==="adjudicator") await desk.getByLabel("I resolved the independent reviews.").check();
  const downloaded=desk.page().waitForEvent("download");
  await desk.getByRole("button",{name:"Submit "+role+" review"}).click();
  return JSON.parse(await fs.readFile(await (await downloaded).path(),"utf8"));
}
test("field review packets, independent approval and evaluation use isolated synthetic data",async({page,seed})=>{
  test.setTimeout(90000);
  const root=await fixture(page);
  try {
    const desk=await open(page,seed);
    await desk.getByLabel("Open field dataset folder").setInputFiles(root);
    await expect(desk.getByText("unannotated · 1")).toBeVisible();
    await desk.getByLabel("Field dataset gallery").selectOption("inat-999999999");
    const ids={first:"qa-first",second:"qa-second",adjudicator:"qa-judge",approver:"qa-approve",evaluator:"qa-eval"};
    for(const [role,id] of Object.entries(ids)) await desk.getByLabel(role+" reviewer ID").fill(id);
    await desk.getByRole("button",{name:"Save assignment"}).click();
    await selectRole(desk,"first",ids.first);
    const first=await review(desk,"first",.3);
    expect(first.role).toBe("first");
    await desk.getByLabel("Workspace role").selectOption("coordinator");
    await desk.getByLabel("Field dataset gallery").selectOption("inat-999999999");
    const packetDownload=page.waitForEvent("download");
    await desk.getByRole("button",{name:"Download second packet"}).click();
    const packet=JSON.parse(await fs.readFile(await (await packetDownload).path(),"utf8"));
    expect(packet.events).toEqual([]);
    await selectRole(desk,"second",ids.second);
    const second=await review(desk,"second",.7);
    expect(second.references).toEqual([]);
    await selectRole(desk,"adjudicator",ids.adjudicator);
    await desk.getByRole("button",{name:"compare",exact:true}).click();
    await expect(desk.getByText(/Green shows agreement/)).toBeVisible();
    await review(desk,"adjudicator",.5);
    await selectRole(desk,"approver",ids.approver);
    await desk.getByLabel("Reviewer notes").fill("Synthetic independent approval");
    await desk.getByLabel("I independently reviewed the final annotation and made this decision.").check();
    const approval=page.waitForEvent("download");
    await desk.getByRole("button",{name:"Submit approver review"}).click();
    expect(JSON.parse(await fs.readFile(await (await approval).path(),"utf8")).decision).toBe("approve");
    await selectRole(desk,"evaluator",ids.evaluator);
    await desk.getByLabel("Frozen protocol revision").fill("qa-frozen-v1");
    await desk.getByLabel(/I confirm the detector and protocol were frozen/).check();
    await desk.getByRole("button",{name:"Run approved evaluation"}).click();
    await expect(desk.getByText(/Review priority .* heuristic/)).toBeVisible();
    const reportDownload=page.waitForEvent("download");
    await desk.getByRole("button",{name:"Export evaluation report"}).click();
    const report=JSON.parse(await fs.readFile(await (await reportDownload).path(),"utf8"));
    expect(report.scores).toHaveLength(1);
    expect(report.scores[0].split).toBe("final");
    expect(report.scores[0].truth).toBeUndefined();
  } finally {await fs.rm(root,{recursive:true,force:true});}
});
test("field gallery remains usable on a narrow screen and rejects a changed split",async({page,seed})=>{
  await page.setViewportSize({width:390,height:844});
  const root=await fixture(page);
  try {
    const file=path.join(root,"split-lock.json"),lock=JSON.parse(await fs.readFile(file,"utf8")),original=JSON.stringify(lock);
    lock.cases[0].split="training";await fs.writeFile(file,JSON.stringify(lock));
    const desk=await open(page,seed);
    await desk.getByLabel("Open field dataset folder").setInputFiles(root);
    await expect(desk.getByRole("alert")).toContainText("split differs");
    await fs.writeFile(file,original);
    await desk.getByLabel("Open field dataset folder").setInputFiles(root);
    await expect(desk.getByRole("region",{name:"Field photo gallery"})).toBeVisible();
    await expect(desk.getByRole("button",{name:/inat-999999999/})).toBeVisible();
  } finally {await fs.rm(root,{recursive:true,force:true});}
});
