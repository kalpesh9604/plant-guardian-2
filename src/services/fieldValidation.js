import { encodeMask, segmentLeaves, VISION_VERSION } from "./leafVision.js";

export const FIELD_ROLES = ["first","second","adjudicator","approver","evaluator"];
export const FIELD_SPLITS = ["training","development","final"];
export const FIELD_MAX_SIDE = 512;
export const FIELD_CONDITIONS = {
  scene:["unknown","field","controlled"], lighting:["unknown","bright","dim","uneven"],
  background:["unknown","simple","complex"], overlap:["unknown","none","present"],
  damage:["unknown","none","visible"], angle:["unknown","top","oblique","side"]
};
export const emptyFieldConditions = () => Object.fromEntries(Object.keys(FIELD_CONDITIONS).map(k=>[k,"unknown"]));
const id = s => typeof s === "string" && /^[a-zA-Z0-9_-]{2,64}$/.test(s);
const sha = s => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const note = s => typeof s === "string" && s.trim().length > 0 && s.length <= 2000;
const positive = n => Number.isInteger(n) && n > 0;
export function fieldSize(width,height) {
  if (!positive(width) || !positive(height) || width > 20000 || height > 20000) throw new Error("Invalid image dimensions.");
  const scale=Math.min(1,FIELD_MAX_SIDE/Math.max(width,height));
  return { width:Math.max(1,Math.floor(width*scale)), height:Math.max(1,Math.floor(height*scale)) };
}
export function validateFieldRegistry(registry) {
  if (registry?.format !== "plant-vision-field-registry-v1" || !Array.isArray(registry.cases) || !note(registry.source))
    throw new Error("Invalid field registry.");
  const ids=new Set(), hashes=new Set(), observations=new Set(), groups=new Map();
  for (const c of registry.cases) {
    if (!/^inat-\d+$/.test(c.id) || !new RegExp("^images/"+c.id+"[.](jpg|jpeg|png)$").test(c.file) ||
        !sha(c.sha256) || !sha(c.observerGroup) || !positive(c.observationId) || !positive(c.photoId) ||
        c.id !== "inat-"+c.photoId || c.license !== "CC0 1.0" ||
        c.licenseUrl !== "https://creativecommons.org/publicdomain/zero/1.0/" ||
        c.source !== "https://www.inaturalist.org/photos/"+c.photoId ||
        c.observation !== "https://www.inaturalist.org/observations/"+c.observationId ||
        !note(c.attribution) || !note(c.species) || !FIELD_SPLITS.includes(c.split))
      throw new Error("Invalid field provenance or split: "+(c.id || "unknown"));
    const size=fieldSize(c.width,c.height);
    if (c.annotationWidth !== size.width || c.annotationHeight !== size.height)
      throw new Error("Invalid annotation dimensions: "+c.id);
    if (ids.has(c.id) || hashes.has(c.sha256) || observations.has(c.observationId) ||
        (groups.has(c.observerGroup) && groups.get(c.observerGroup) !== c.split))
      throw new Error("Duplicate photo, observation or cross-split observer: "+c.id);
    ids.add(c.id); hashes.add(c.sha256); observations.add(c.observationId); groups.set(c.observerGroup,c.split);
  }
  return registry.cases;
}
export function validateFieldSplitLock(registry,lock) {
  const cases=validateFieldRegistry(registry);
  if(lock?.format!=="plant-vision-field-split-lock-v1" || !Array.isArray(lock.cases) || lock.cases.length!==cases.length)
    throw new Error("The field split lock is missing or invalid.");
  const expected=new Map(lock.cases.map(c=>[c.id,c]));
  if(expected.size!==cases.length || cases.some(c=>{
    const frozen=expected.get(c.id);
    return !frozen || frozen.sha256!==c.sha256 || frozen.split!==c.split || frozen.observerGroup!==c.observerGroup;
  })) throw new Error("The field split differs from the frozen lock. Review changes before proceeding.");
  return cases;
}
export function decodeFieldMask(runs,size) {
  if (!positive(size) || size > FIELD_MAX_SIDE**2 || !Array.isArray(runs)) throw new Error("Invalid mask.");
  const out=new Uint8Array(size); let offset=0;
  for (const run of runs) {
    if (!Array.isArray(run) || run.length !== 2 || ![0,1].includes(run[0]) || !positive(run[1]) || offset+run[1] > size)
      throw new Error("Invalid mask encoding.");
    out.fill(run[0],offset,offset+run[1]); offset+=run[1];
  }
  if (offset !== size) throw new Error("Mask dimensions do not match.");
  return out;
}
export function fieldMetrics(a,b) {
  if (!a || !b || a.length !== b.length || !a.length) throw new Error("Mask dimensions do not match.");
  let tp=0,fp=0,fn=0;
  for (let p=0;p<a.length;p++) {
    if (![0,1].includes(a[p]) || ![0,1].includes(b[p])) throw new Error("Invalid binary mask.");
    if (a[p] && b[p]) tp++; else if (a[p]) fp++; else if (b[p]) fn++;
  }
  const ratio=(x,y)=>y ? x/y : null;
  return {tp,fp,fn,iou:ratio(tp,tp+fp+fn),dice:ratio(2*tp,2*tp+fp+fn),
    precision:ratio(tp,tp+fp),recall:ratio(tp,tp+fn)};
}
export function paintField(mask,width,height,from,to,radius,value) {
  if (mask.length !== width*height || width*height > FIELD_MAX_SIDE**2 || ![0,1].includes(value) ||
      !Number.isInteger(radius) || radius < 1 || radius > 40) throw new Error("Invalid brush.");
  const next=Uint8Array.from(mask), steps=Math.max(1,Math.ceil(Math.hypot(to.x-from.x,to.y-from.y)/Math.max(1,radius/2)));
  if (steps > FIELD_MAX_SIDE*2 || ![from.x,from.y,to.x,to.y].every(Number.isFinite)) throw new Error("Invalid stroke.");
  for (let i=0;i<=steps;i++) {
    const x=from.x+(to.x-from.x)*i/steps,y=from.y+(to.y-from.y)*i/steps;
    for (let py=Math.max(0,Math.floor(y-radius));py<=Math.min(height-1,Math.ceil(y+radius));py++)
      for (let px=Math.max(0,Math.floor(x-radius));px<=Math.min(width-1,Math.ceil(x+radius));px++)
        if ((px-x)**2+(py-y)**2 <= radius**2) next[py*width+px]=value;
  }
  return next;
}
// Disconnected components are warnings. A visible leaf can be split by occlusion.
function components(mask,width,height) {
  const seen=new Uint8Array(mask.length), queue=new Int32Array(mask.length); let count=0;
  for (let p=0;p<mask.length;p++) {
    if (!mask[p] || seen[p]) continue;
    count++; let head=0,tail=0; queue[tail++]=p; seen[p]=1;
    while(head<tail) {
      const q=queue[head++],x=q%width,y=Math.floor(q/width);
      for (const n of [x ? q-1 : -1,x+1<width ? q+1 : -1,y ? q-width : -1,y+1<height ? q+width : -1])
        if(n>=0 && mask[n] && !seen[n]) { seen[n]=1; queue[tail++]=n; }
    }
  }
  return count;
}
export function readFieldLayers(instances,width,height,emptyConfirmed) {
  if (!positive(width) || !positive(height) || width > FIELD_MAX_SIDE || height > FIELD_MAX_SIDE ||
      !Array.isArray(instances) || instances.length > 64 || typeof emptyConfirmed !== "boolean")
    throw new Error("Invalid annotation dimensions or regions.");
  if ((!instances.length) !== emptyConfirmed) throw new Error("Confirm empty images explicitly.");
  const size=width*height, union=new Uint8Array(size), damage=new Uint8Array(size), ids=new Set(), warnings=[];
  const decoded=instances.map(i => {
    if (!id(i.id) || ids.has(i.id)) throw new Error("Duplicate or invalid leaf ID.");
    ids.add(i.id);
    const mask=decodeFieldMask(i.mask,size), marked=decodeFieldMask(i.damage,size);
    if (!mask.some(Boolean)) throw new Error("Empty leaf region.");
    for(let p=0;p<size;p++) {
      if(mask[p] && union[p]) throw new Error("Leaf boundaries overlap.");
      if(marked[p] && !mask[p]) throw new Error("Damage lies outside its leaf.");
      if(mask[p]) union[p]=1;
      if(marked[p]) damage[p]=1;
    }
    if(components(mask,width,height)>1) warnings.push("Disconnected visible region: "+i.id);
    return {id:i.id,mask,damage:marked};
  });
  return {instances:decoded,union,damage,warnings};
}
export function validateFieldAssignment(assignment,entry) {
  if (assignment?.format !== "plant-vision-field-assignment-v1" || assignment.imageId !== entry.id ||
      assignment.sha256 !== entry.sha256 || assignment.split !== entry.split ||
      !FIELD_ROLES.every(r=>id(assignment.roles?.[r])) ||
      new Set(FIELD_ROLES.map(r=>assignment.roles[r].toLowerCase())).size !== FIELD_ROLES.length)
    throw new Error("Assign five distinct reviewer and evaluator IDs to this image.");
  return assignment;
}
export function makeFieldAssignment(entry,roles) {
  return validateFieldAssignment({format:"plant-vision-field-assignment-v1",imageId:entry.id,sha256:entry.sha256,split:entry.split,roles},entry);
}
function readEvent(event,entry,assignment) {
  if(event?.format !== "plant-vision-field-event-v1" || !id(event.eventId) || !note(event.createdAt) ||
    !Number.isFinite(Date.parse(event.createdAt)) || event.imageId !== entry.id ||
    event.sha256 !== entry.sha256 || event.split !== entry.split || !["first","second","adjudicator","approver"].includes(event.role) ||
    !id(event.actor) || event.actor.toLowerCase() !== assignment.roles[event.role].toLowerCase() ||
    !note(event.notes) || !["low","medium","high"].includes(event.confidence) ||
    !Array.isArray(event.references) || !event.references.every(id))
    throw new Error("Invalid event, assignment or reviewer information.");
  if(event.role === "approver") {
    if (!["approve","dispute"].includes(event.decision) || event.confirmed !== true)
      throw new Error("An explicit approval decision is required.");
    return null;
  }
  if(event.width !== entry.annotationWidth || event.height !== entry.annotationHeight ||
    !["wholeImage","boundaries","damage"].every(k=>event.checks?.[k] === true) ||
    !Object.entries(FIELD_CONDITIONS).every(([k,values])=>values.includes(event.conditions?.[k])))
    throw new Error("Image dimensions or review checklist do not match.");
  return readFieldLayers(event.instances,event.width,event.height,event.emptyConfirmed);
}
export function fieldAgreement(a,b) {
  const foreground=fieldMetrics(a.union,b.union), damage=fieldMetrics(a.damage,b.damage);
  const size=a.union.length, owner=new Int16Array(size).fill(-1), areasA=new Uint32Array(a.instances.length),
    areasB=new Uint32Array(b.instances.length), intersections=Array.from(a.instances,()=>new Uint32Array(b.instances.length));
  a.instances.forEach((leaf,i)=>{ for(let p=0;p<size;p++) if(leaf.mask[p]) {owner[p]=i; areasA[i]++;} });
  b.instances.forEach((leaf,j)=>{ for(let p=0;p<size;p++) if(leaf.mask[p]) {areasB[j]++; if(owner[p]>=0) intersections[owner[p]][j]++;} });
  const pairs=[];
  for(let i=0;i<areasA.length;i++) for(let j=0;j<areasB.length;j++) {
    const n=intersections[i][j], total=areasA[i]+areasB[j]-n;
    if(n && total) pairs.push({i,j,score:n/total});
  }
  pairs.sort((x,y)=>y.score-x.score);
  const left=new Set(),right=new Set();
  for(const p of pairs) if(p.score>=.5 && !left.has(p.i) && !right.has(p.j)) {left.add(p.i);right.add(p.j);}
  const disputed=(foreground.iou != null && foreground.iou < .85) ||
    (damage.iou != null && damage.iou < .7) || left.size !== a.instances.length || right.size !== b.instances.length;
  const duplicateSuspected=a.instances.length>0 && foreground.iou===1 &&
    (damage.iou===1 || damage.iou===null) && !disputed &&
    pairs.filter(p=>p.score===1).length===a.instances.length;
  return {foreground,damage,matchedLeaves:left.size,duplicateSuspected,disputed:disputed || duplicateSuspected};
}
export function fieldWorkflow(entry,assignment,events=[]) {
  validateFieldAssignment(assignment,entry);
  if(!Array.isArray(events)) throw new Error("Invalid event history.");
  const state={status:"unannotated",first:null,second:null,adjudication:null,approval:null,agreement:null};
  const seen=new Set();
  for(const event of events) {
    const layers=readEvent(event,entry,assignment);
    if(seen.has(event.eventId)) throw new Error("Duplicate review event.");
    seen.add(event.eventId);
    const refs=event.references, equals=expected=>refs.length===expected.length && expected.every((v,i)=>refs[i]===v);
    if(event.role === "first" && !state.first && equals([])) {
      state.first={event,layers}; state.status="first review complete";
    } else if(event.role === "second" && state.first && !state.second && equals([])) {
      state.second={event,layers}; state.agreement=fieldAgreement(state.first.layers,layers);
      state.status=state.agreement.disputed ? "disputed" : "second review complete";
    } else if(event.role === "adjudicator" && state.second && (!state.adjudication || state.approval?.event.decision === "dispute") &&
      equals([state.first.event.eventId,state.second.event.eventId,...(state.approval ? [state.approval.event.eventId] : [])])) {
      if(event.resolved !== true) throw new Error("Adjudication must explicitly resolve disagreements.");
      state.adjudication={event,layers}; state.approval=null; state.status="adjudicated";
    } else if(event.role === "approver" && state.adjudication && !state.approval && equals([state.adjudication.event.eventId])) {
      state.approval={event}; state.status=event.decision === "approve" ? "approved" : "disputed";
    } else throw new Error("Review is out of order or references do not match.");
  }
  return state;
}
export function makeFieldEvent(entry,assignment,events,role,actor,data) {
  validateFieldAssignment(assignment,entry);
  if(!FIELD_ROLES.includes(role) || role === "evaluator" || !id(actor) || assignment.roles[role].toLowerCase() !== actor.toLowerCase())
    throw new Error("This reviewer is not assigned to that role.");
  const state=fieldWorkflow(entry,assignment,events);
  const references=role === "adjudicator" ? [state.first?.event.eventId,state.second?.event.eventId,
    ...(state.approval?.event.decision === "dispute" ? [state.approval.event.eventId] : [])] :
    role === "approver" ? [state.adjudication?.event.eventId] : [];
  const event={format:"plant-vision-field-event-v1",eventId:crypto.randomUUID(),createdAt:new Date().toISOString(),imageId:entry.id,sha256:entry.sha256,
    split:entry.split,role,actor,references,...data};
  if(event.role!==role || event.actor!==actor || event.imageId!==entry.id || event.sha256!==entry.sha256 ||
    event.split!==entry.split || event.format!=="plant-vision-field-event-v1" || references!==event.references)
    throw new Error("Review identity cannot be changed.");
  fieldWorkflow(entry,assignment,[...events,event]);
  return event;
}
// A blind reviewer receives only their assignment and photo. The coordinator later merges the event.
export function makeBlindFieldEvent(entry,assignment,role,actor,data) {
  validateFieldAssignment(assignment,entry);
  if(!["first","second"].includes(role) || !id(actor) || assignment.roles[role].toLowerCase()!==actor.toLowerCase())
    throw new Error("This reviewer is not assigned to that blind role.");
  const event={...data,format:"plant-vision-field-event-v1",eventId:crypto.randomUUID(),createdAt:new Date().toISOString(),imageId:entry.id,
    sha256:entry.sha256,split:entry.split,role,actor,references:[]};
  readEvent(event,entry,assignment);
  return event;
}
export function fieldPrediction(rgba,width,height) {
  // The existing detector runs at its supported resolution. Map its mask back to annotation pixels.
  const scale=Math.min(1,320/Math.max(width,height)), w=Math.max(1,Math.floor(width*scale)),h=Math.max(1,Math.floor(height*scale));
  const small=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const p=(Math.min(height-1,Math.floor(y*height/h))*width+Math.min(width-1,Math.floor(x*width/w)))*4;
    small.set(rgba.subarray(p,p+4),(y*w+x)*4);
  }
  const result=segmentLeaves(small,w,h), mask=new Uint8Array(width*height);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++)
    mask[y*width+x]=result.mask[Math.min(h-1,Math.floor(y*h/height))*w+Math.min(w-1,Math.floor(x*w/width))];
  return {mask,review:result.review,quality:result.quality};
}
export function encodeFieldLayers(instances) {
  return instances.map(i=>({id:i.id,mask:encodeMask(i.mask),damage:encodeMask(i.damage)}));
}

// Evaluation is deliberately unavailable until an independent approval and a frozen protocol exist.
export function scoreFieldApproved(entry,assignment,events,actor,rgba,protocol) {
  validateFieldAssignment(assignment,entry);
  if(!id(actor) || assignment.roles.evaluator.toLowerCase()!==actor.toLowerCase())
    throw new Error("Only the assigned evaluator may score this image.");
  if(!protocol || !id(protocol.revision) || protocol.frozen!==true)
    throw new Error("Declare a frozen evaluation protocol and revision first.");
  const state=fieldWorkflow(entry,assignment,events);
  if(state.status!=="approved") throw new Error("Independent approval is required before scoring.");
  const {width,height}= {width:entry.annotationWidth,height:entry.annotationHeight};
  if(!rgba || rgba.length!==width*height*4) throw new Error("Image dimensions do not match.");
  const prediction=fieldPrediction(rgba,width,height), truth=state.adjudication.layers;
  return {imageId:entry.id,sha256:entry.sha256,split:entry.split,protocol:protocol.revision,
    detectorVersion:VISION_VERSION,conditions:state.adjudication.event.conditions,metrics:fieldMetrics(prediction.mask,truth.union),
    reviewPriority:prediction.review,agreement:state.agreement,truth:truth.union,prediction:prediction.mask};
}
export function summarizeFieldScores(scores) {
  const summarize=list=>{
    const values=key=>list.map(s=>s.metrics[key]).filter(v=>v!=null).sort((a,b)=>a-b);
    const stats=key=>{const v=values(key),n=v.length; return {count:n,mean:n ? v.reduce((a,b)=>a+b,0)/n : null,
      median:n ? (v[Math.floor((n-1)/2)]+v[Math.floor(n/2)])/2 : null};};
    const iou=stats("iou"),failures=list.filter(s=>s.metrics.iou!=null && s.metrics.iou<.5).length;
    return {count:list.length,iou,dice:stats("dice"),precision:stats("precision"),recall:stats("recall"),
      failures,failureRate:iou.count ? failures/iou.count : null};
  };
  // Never pool controlled and field results, or different splits and protocol revisions.
  const cohorts={};
  for(const s of scores) {const k=[s.conditions.scene,s.split,s.detectorVersion,s.protocol].join("/"); (cohorts[k] ||= []).push(s);}
  return Object.fromEntries(Object.entries(cohorts).map(([key,list])=>{
    const groups={};
    for(const k of ["lighting","background","overlap","damage","reviewPriority"]) {
      const value=s=>k==="reviewPriority" ? s.reviewPriority : s.conditions[k];
      for(const v of new Set(list.map(value))) groups[k+"/"+v]=summarize(list.filter(s=>value(s)===v));
    }
    return [key,{...summarize(list),groups}];
  }));
}
