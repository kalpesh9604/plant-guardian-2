const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const load=()=>import("../../src/services/fieldValidation.js");
const entry={id:"inat-123",photoId:123,sha256:"a".repeat(64),split:"final",annotationWidth:4,annotationHeight:4};
const roles={first:"reviewer-one",second:"reviewer-two",adjudicator:"reviewer-three",approver:"reviewer-four",evaluator:"reviewer-five"};
function data(v,mask=[1,1,0,0,1,1,0,0,0,0,0,0,0,0,0,0]) {
  const damage=new Uint8Array(16);
  return {width:4,height:4,instances:v.encodeFieldLayers([{id:"leaf-1",mask:Uint8Array.from(mask),damage}]),
    emptyConfirmed:false,conditions:{...v.emptyFieldConditions(),scene:"field",lighting:"uneven",overlap:"none"},
    checks:{wholeImage:true,boundaries:true,damage:true},notes:"Test-only annotation",confidence:"medium",resolved:true};
}
function history(v,secondData) {
  const assignment=v.makeFieldAssignment(entry,roles), events=[];
  const add=(role,d)=>events.push(v.makeFieldEvent(entry,assignment,events,role,roles[role],d));
  add("first",data(v)); add("second",secondData || data(v)); add("adjudicator",data(v));
  return {assignment,events,add};
}
test("field registry, frozen split, source licenses and file hashes are intact",async()=>{
  const v=await load(),root=path.resolve(__dirname,"../../vision-evaluation/field-v2-3");
  const registry=JSON.parse(await fs.readFile(path.join(root,"manifest.json")));
  const lock=JSON.parse(await fs.readFile(path.join(root,"split-lock.json")));
  const cases=v.validateFieldSplitLock(registry,lock);
  assert.equal(cases.length,141);
  assert.equal(new Set(cases.map(c=>c.species)).size,17);
  const crypto=require("node:crypto");
  for(const c of cases) {
    const bytes=await fs.readFile(path.join(root,c.file));
    assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"),c.sha256);
  }
  const altered=structuredClone(registry); altered.cases[0].split="final";
  assert.throws(()=>v.validateFieldSplitLock(altered,lock));
  const duplicate=structuredClone(registry); duplicate.cases[1].observerGroup=duplicate.cases[0].observerGroup;
  duplicate.cases[1].split=duplicate.cases[0].split;
  assert.throws(()=>v.validateFieldSplitLock(duplicate,lock));
});
test("mask quality rejects invalid dimensions, empty and overlapping leaves, and out-of-leaf damage",async()=>{
  const v=await load(),d=data(v);
  assert.throws(()=>v.decodeFieldMask([[1,17]],16));
  assert.throws(()=>v.decodeFieldMask([[1,0]],16));
  assert.throws(()=>v.readFieldLayers([],4,4,false));
  assert.equal(v.readFieldLayers([],4,4,true).union.length,16);
  assert.throws(()=>v.readFieldLayers([...d.instances,{...d.instances[0],id:"leaf-2"}],4,4,false));
  assert.throws(()=>v.readFieldLayers([...d.instances,d.instances[0]],4,4,false));
  const bad=structuredClone(d.instances); bad[0].damage=[[0,15],[1,1]];
  assert.throws(()=>v.readFieldLayers(bad,4,4,false));
  const disconnected=structuredClone(d.instances); disconnected[0].mask=[[1,1],[0,14],[1,1]];
  assert.equal(v.readFieldLayers(disconnected,4,4,false).warnings.length,1);
  assert.deepEqual(v.fieldSize(2048,1024),{width:512,height:256});
  assert.throws(()=>v.fieldSize(0,10));
});
test("blind roles are distinct, bound to image and isolated from other review payloads",async()=>{
  const v=await load(),assignment=v.makeFieldAssignment(entry,roles);
  assert.throws(()=>v.makeFieldAssignment(entry,{...roles,second:"REVIEWER-ONE"}));
  assert.throws(()=>v.makeBlindFieldEvent(entry,assignment,"second",roles.first,data(v)));
  const first=v.makeBlindFieldEvent(entry,assignment,"first",roles.first,data(v));
  const second=v.makeBlindFieldEvent(entry,assignment,"second",roles.second,data(v));
  assert.deepEqual(second.references,[]);
  assert.equal(v.fieldWorkflow(entry,assignment,[first]).status,"first review complete");
  assert.throws(()=>v.fieldWorkflow(entry,assignment,[second]));
  assert.throws(()=>v.fieldWorkflow(entry,assignment,[first,first]));
  assert.throws(()=>v.fieldWorkflow(entry,assignment,[{...first,sha256:"b".repeat(64)}]));
  assert.throws(()=>v.fieldWorkflow(entry,assignment,[{...first,actor:null}]));
  assert.throws(()=>v.fieldWorkflow(entry,assignment,[{...first,checks:{}}]));
  assert.throws(()=>v.fieldWorkflow(entry,assignment,[{...first,conditions:{}}]));
});
test("disagreement and suspected duplicate reviews require adjudication and independent approval",async()=>{
  const v=await load(),{assignment,events,add}=history(v);
  const state=v.fieldWorkflow(entry,assignment,events);
  assert.equal(state.status,"adjudicated");
  assert.equal(state.agreement.duplicateSuspected,true);
  assert.equal(state.agreement.disputed,true);
  const pixels=new Uint8ClampedArray(64).fill(120);
  assert.throws(()=>v.scoreFieldApproved(entry,assignment,events,roles.evaluator,pixels,{revision:"frozen-v1",frozen:true}));
  add("approver",{decision:"dispute",confirmed:true,notes:"Review boundary",confidence:"low"});
  assert.equal(v.fieldWorkflow(entry,assignment,events).status,"disputed");
  add("adjudicator",data(v));
  add("approver",{decision:"approve",confirmed:true,notes:"Reviewed final",confidence:"high"});
  assert.equal(v.fieldWorkflow(entry,assignment,events).status,"approved");
  assert.throws(()=>v.scoreFieldApproved(entry,assignment,events,roles.first,pixels,{revision:"frozen-v1",frozen:true}));
  assert.throws(()=>v.scoreFieldApproved(entry,assignment,events,roles.evaluator,pixels,{revision:"frozen-v1",frozen:false}));
  const score=v.scoreFieldApproved(entry,assignment,events,roles.evaluator,pixels,{revision:"frozen-v1",frozen:true});
  assert.equal(score.imageId,entry.id);
  assert.equal(score.metrics.iou,0);
  assert.equal(score.conditions.scene,"field");
  assert.throws(()=>add("approver",{decision:"approve",confirmed:true,notes:"Again",confidence:"high"}));
});
test("metrics handle empty masks, category summaries remain separated and use defined denominators",async()=>{
  const v=await load();
  assert.deepEqual(v.fieldMetrics([1,1,0,0],[1,0,1,0]),{tp:1,fp:1,fn:1,iou:1/3,dice:.5,precision:.5,recall:.5});
  assert.equal(v.fieldMetrics([0],[0]).iou,null);
  assert.equal(v.fieldMetrics([0],[1]).recall,0);
  assert.throws(()=>v.fieldMetrics([2],[0]));
  const base={split:"final",detectorVersion:"v1",protocol:"p1",reviewPriority:"High",
    conditions:{...v.emptyFieldConditions(),scene:"field"},metrics:{iou:.25,dice:.4,precision:.5,recall:.3}};
  const summary=v.summarizeFieldScores([base,{...base,conditions:{...base.conditions,scene:"controlled"}},
    {...base,split:"development"},{...base,protocol:"p2"}]);
  assert.equal(Object.keys(summary).length,4);
  assert.equal(summary["field/final/v1/p1"].failureRate,1);
  assert.equal(summary["field/final/v1/p1"].groups["reviewPriority/High"].count,1);
});
