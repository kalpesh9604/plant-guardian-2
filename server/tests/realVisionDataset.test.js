const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = path.join(__dirname,"../../vision-evaluation/real-v2-2");
const registry = JSON.parse(fs.readFileSync(path.join(root,"manifest.json"),"utf8"));

test("real registry has distinct licensed files and leaf groups across splits", async () => {
  const v = await import("../../src/services/realVisionDataset.js");
  const entries=v.validateRegistry(registry);
  assert.equal(entries.length,160);
  for (const entry of entries) {
    const bytes=fs.readFileSync(path.join(root,entry.file));
    assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),entry.sha256);
  }
  for (const bad of [{...entries[0],license:"unknown"},{...entries[0],file:"../outside.jpg"},
    {...entries[0],split:"test"},{...entries[0],conditions:{}}])
    assert.throws(() => v.validateRegistry({...registry,cases:[bad]}));
  assert.throws(() => v.validateRegistry({...registry,cases:[entries[0],{...entries[1],sourceGroup:entries[0].sourceGroup}]}));
});

test("test-only masks enforce ownership, dimensions, damage and independent review", async () => {
  const v = await import("../../src/services/realVisionDataset.js");
  const entry=registry.cases[0], mask=new Uint8Array(9), damage=new Uint8Array(9);
  mask[4]=1; damage[4]=1;
  const instance={id:"leaf-1",mask,damage};
  const make=(id,role="annotator",instances=[instance],empty=false) =>
    v.makeRealAnnotation(entry,3,3,instances,{id,role,independent:true,reviewed:true},empty);
  const a=make("annotator-a"), b=make("annotator-b"), c=make("reviewer","adjudicator");
  assert.equal(v.assertAnnotationOwner(a,entry,"annotator-a").instances.length,1);
  assert.throws(() => v.assertAnnotationOwner(a,entry,"annotator-b"));
  assert.throws(() => v.reviewRealAnnotations(a,a,entry));
  assert.throws(() => v.reviewRealAnnotations(a,b,{...entry,split:"final"}));
  assert.throws(() => v.reviewRealAnnotations(a,b,entry,make("annotator-a","adjudicator")));
  assert.throws(() => make("annotator-a","annotator",[instance,{...instance,id:"leaf-2"}]));
  const outside=Uint8Array.from(damage); outside[0]=1;
  assert.throws(() => make("annotator-a","annotator",[{...instance,damage:outside}]));
  assert.throws(() => make("annotator-a","annotator",[]));
  assert.equal(make("annotator-a","annotator",[],true).emptyConfirmed,true);
  assert.throws(() => v.readRealAnnotation({...a,width:4},entry));
  const result=v.reviewRealAnnotations(a,b,entry,c);
  assert.equal(result.agreement.foreground.iou,1);
  assert.equal(result.agreement.instances.matched,1);
  assert.equal(v.readRealFinal(result.final,entry).damage[4],1);
  assert.throws(() => v.readRealFinal({...result.final,annotation:a.annotation},entry));
});

test("real score summaries calculate median, failures and categories without synthetic inputs", async () => {
  const { distribution,summarizeRealScores } = await import("../../src/services/realVisionDataset.js");
  assert.deepEqual(distribution([null,1,.2,.8]),{count:3,mean:2/3,median:.8});
  const scores=[.2,.8].map((iou,i) => ({metrics:{iou,dice:iou,precision:iou,recall:iou},
    conditions:{lighting:i ? "even" : "low",background:"neutral",overlap:"none"},review:i ? "Low" : "High"}));
  const s=summarizeRealScores(scores);
  assert.equal(s.iou.median,.5);
  assert.equal(s.failureRate,.5);
  assert.equal(s.categories.lighting.low.count,1);
  assert.equal(s.review.High.iou.mean,.2);
  assert.equal(summarizeRealScores([]).failureRate,null);
});
