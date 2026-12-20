const test = require("node:test");
const assert = require("node:assert/strict");

test("local segmentation separates regions and flags difficult images", async () => {
  const vision = await import("../../src/services/leafVision.js");
  const { syntheticCase } = await import("../../vision-evaluation/fixtures.mjs");
  const { readVisionCase } = await import("../../src/services/visionDataset.js");
  const manifest = require("../../vision-evaluation/manifest.json");
  const run = id => {
    const image = readVisionCase(syntheticCase(manifest.cases.find(c => c.id === id), manifest));
    return { image, result: vision.segmentLeaves(image.rgba, image.width, image.height) };
  };
  assert.equal(run("single").result.regions.length, 1);
  assert.equal(run("separate").result.regions.length, 2);
  assert.equal(run("overlap").result.regions.length, 1);
  assert.match(run("overlap").result.warnings.join(" "), /overlapping/);
  assert.ok(run("dark").result.quality.flags.includes("Low exposure"));
  const green = run("green-background");
  assert.ok(vision.maskMetrics(green.result.mask, green.image.truth).precision < 1);
  assert.equal(run("empty").result.regions.length, 0);
  assert.throws(() => vision.segmentLeaves(new Uint8Array(3), 1, 1));
});

test("mask metrics, corrections and invalid encodings are checked", async () => {
  const v = await import("../../src/services/leafVision.js");
  assert.deepEqual(v.maskMetrics([1,1,0,0], [1,0,1,0]), { tp: 1, fp: 1, fn: 1, iou: 1/3, dice: .5, precision: .5, recall: .5 });
  assert.equal(v.maskMetrics([0], [0]).iou, null);
  assert.throws(() => v.maskMetrics([2], [1]));
  assert.throws(() => v.maskMetrics([1,0], [1]));
  assert.throws(() => v.decodeMask([[1,5]], 4));
  assert.throws(() => v.decodeMask([[1,2]], 4));
  const painted = v.paintMask(new Uint8Array(9), 3, 3, 1, 1, 1, 1);
  assert.equal(painted.reduce((a,b) => a+b, 0), 5);
  assert.deepEqual(v.decodeMask(v.encodeMask(painted), 9), painted);
  const stroke = v.paintLine(new Uint8Array(20), 10, 2, { x: 0, y: 0 }, { x: 9, y: 0 }, 1, 1);
  assert.ok(stroke.slice(0, 10).every(Boolean));
});

test("region observations report enclosed gaps and color clusters without diagnosis", async () => {
  const v = await import("../../src/services/leafVision.js");
  const rgba = new Uint8ClampedArray(7*7*4), mask = new Uint8Array(49).fill(1);
  for (let p = 0; p < 49; p++) rgba.set([30,140,40,255], p*4);
  for (const p of [16,17,18]) rgba.set([150,90,30,255], p*4);
  mask[24] = 0; mask[25] = 0; mask[31] = 0;
  const { labels, regions } = v.maskRegions(mask, 7, 7);
  const a = v.analyzeRegion(rgba, 7, 7, labels, regions[0]);
  assert.equal(a.holes, 1);
  assert.equal(a.holePixels, 3);
  assert.equal(a.spotClusters, 1);
});

test("seeded splitting partitions a connected region without changing its foreground", async () => {
  const v = await import("../../src/services/leafVision.js");
  const { labels } = v.maskRegions(new Uint8Array(12).fill(1), 4, 3);
  const split = v.splitRegion(labels, 4, 3, 1, [{ x: 0, y: 1 }, { x: 3, y: 1 }]);
  assert.equal(split.regions.length, 2);
  assert.equal(split.regions.reduce((sum,r) => sum + r.area, 0), 12);
  assert.notEqual(split.labels[4], split.labels[7]);
  assert.throws(() => v.splitRegion(labels, 4, 3, 1, [{ x: 0, y: 1 }, { x: 0, y: 1 }]));
});

test("evaluation excludes unreviewed real masks and reports ordinal review groups", async () => {
  const { evaluateCases, readVisionCase } = await import("../../src/services/visionDataset.js");
  const { syntheticCase } = await import("../../vision-evaluation/fixtures.mjs");
  const manifest = require("../../vision-evaluation/manifest.json");
  const record = syntheticCase(manifest.cases[0], manifest);
  const unreviewed = { ...record, metadata: { ...record.metadata, sourceType: "user_provided" } };
  const result = evaluateCases([record, unreviewed]);
  assert.equal(result.evaluatedCases, 1);
  assert.equal(result.unreviewedExcluded, 1);
  assert.equal(result.cases[1].metrics, null);
  assert.equal(result.mean.iou, 1);
  assert.equal(result.reviewGroups.reduce((n,g) => n+g.count, 0), 1);
  assert.throws(() => readVisionCase({ ...record, metadata: { ...record.metadata, license: "" } }));
});

test("licensed photograph registry matches local files", () => {
  const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
  const manifest = require("../../vision-evaluation/commons-manifest.json");
  for (const entry of manifest.cases) {
    const bytes = fs.readFileSync(path.join(__dirname, "../../vision-evaluation", entry.file));
    assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"), entry.sha256);
    assert.equal(entry.license, "CC0 1.0");
    assert.ok(entry.source.startsWith("https://commons.wikimedia.org/"));
  }
});
