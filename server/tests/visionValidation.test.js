const test = require("node:test");
const assert = require("node:assert/strict");

test("enclosed colored patches are recovered while neutral gaps remain open", async () => {
  const { segmentLeaves, segmentLeavesV1 } = await import("../../src/services/leafVision.js");
  const width = 64, height = 64, rgba = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) rgba.set([30,140,45,255], p*4);
  for (let y = 10; y < 14; y++) for (let x = 10; x < 14; x++) rgba.set([155,85,30,255], (y*width+x)*4);
  for (let y = 30; y < 34; y++) for (let x = 30; x < 34; x++) rgba.set([200,200,200,255], (y*width+x)*4);
  const before = segmentLeavesV1(rgba,width,height), after = segmentLeaves(rgba,width,height);
  assert.equal(before.mask[11*width+11], 0);
  assert.equal(after.mask[11*width+11], 1);
  assert.equal(after.mask[31*width+31], 0);
  assert.notEqual(before.version, after.version);
});

test("low exposure adjustment is flagged and retains original quality measurements", async () => {
  const { segmentLeaves, segmentLeavesV1, maskMetrics } = await import("../../src/services/leafVision.js");
  const { syntheticCase } = await import("../../vision-evaluation/fixtures.mjs");
  const { readVisionCase } = await import("../../src/services/visionDataset.js");
  const manifest = require("../../vision-evaluation/manifest.json");
  const image = readVisionCase(syntheticCase(manifest.cases.find(c => c.id === "dark"), manifest));
  const baseline = segmentLeavesV1(image.rgba,image.width,image.height);
  const current = segmentLeaves(image.rgba,image.width,image.height);
  assert.equal(baseline.regions.length, 0);
  assert.ok(maskMetrics(current.mask,image.truth).iou > 0);
  assert.equal(current.review, "High");
  assert.ok(current.quality.flags.includes("Low exposure"));
  assert.ok(current.warnings.some(w => w.includes("adjustment")));
});

test("independent annotation checks reject mismatched images and identities", async () => {
  const v = await import("../../src/services/visionValidation.js");
  const { syntheticCase } = await import("../../vision-evaluation/fixtures.mjs");
  const { readVisionCase } = await import("../../src/services/visionDataset.js");
  const manifest = require("../../vision-evaluation/manifest.json");
  const image = readVisionCase(syntheticCase(manifest.cases[0], manifest));
  const metadata = { ...image.metadata, sourceType:"user_provided", categories:
    Object.fromEntries(Object.keys(v.CATEGORY_OPTIONS).map(k => [k,"unknown"])) };
  const annotation = (id,role) => v.makeAnnotation(image,image.truth,metadata,{ id, role, independent:true, reviewed:true });
  const a = annotation("reviewer1","annotator"), b = annotation("reviewer2","annotator"), c = annotation("reviewer3","adjudicator");
  assert.equal(v.checkAnnotations(a,b).agreement.iou, 1);
  assert.throws(() => v.checkAnnotations(a,a));
  assert.throws(() => v.checkAnnotations(a,{ ...b, rgba: b.rgba.map((x,i) => i === 0 ? x ^ 1 : x) }));
  assert.throws(() => v.checkAnnotations(a,b,{ ...c, annotation:{ ...c.annotation, id:"reviewer1" } }));
  assert.throws(() => v.readAnnotation({ ...a, annotation:{ ...a.annotation, reviewed:false } }));
  const final = v.checkAnnotations(a,b,c).finalCase;
  assert.equal(v.independentlyValidated(final.metadata), true);
  assert.equal(v.independentlyValidated({ ...metadata, manuallyReviewed:true }), false);
  assert.equal(v.compareVersions(final).eligible, true);
});

test("validation summaries separate real, synthetic and unverified cases", async () => {
  const v = await import("../../src/services/visionValidation.js");
  const { syntheticCase } = await import("../../vision-evaluation/fixtures.mjs");
  const manifest = require("../../vision-evaluation/manifest.json");
  const synthetic = syntheticCase(manifest.cases[0], manifest);
  const draft = { ...synthetic, metadata:{ ...synthetic.metadata, sourceType:"user_provided", manuallyReviewed:true } };
  const summary = v.validationSummary([synthetic,draft]);
  assert.equal(summary.synthetic.evaluatedCases, 1);
  assert.equal(summary.real.evaluatedCases, 0);
  assert.equal(summary.real.excluded, 1);
  assert.equal(v.compareVersions(draft).currentMetrics, null);
});
