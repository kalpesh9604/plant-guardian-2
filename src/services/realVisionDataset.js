import { MAX_PIXELS, decodeMask, encodeMask, maskMetrics } from "./leafVision.js";

export const REAL_ANNOTATION = "plant-vision-real-annotation-v1";
export const REAL_FINAL = "plant-vision-real-final-v1";
export const SPLITS = ["training", "development", "final"];
export const REAL_CONDITIONS = {
  lighting:["even","low","high","mixed","unknown"], background:["neutral","complex","green","unknown"],
  overlap:["none","present","unknown"], angle:["front","oblique","mixed","unknown"],
  quality:["clear","blurred","noisy","unknown"], environment:["indoor","outdoor","unknown"],
  shape:["broad","narrow","lobed","compound","other","unknown"],
  resolution:["low","medium","high","unknown"]
};
const validConditions = c => !!c && Object.entries(REAL_CONDITIONS).every(([k,values]) => values.includes(c[k]));
const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const identifier = value => typeof value === "string" && /^[a-zA-Z0-9_-]{2,60}$/.test(value);
const nonempty = value => typeof value === "string" && value.trim().length > 0;

export function validateRegistry(registry) {
  if (registry?.format !== "plant-vision-registry-v1" || !nonempty(registry.licenseEvidence) ||
      !nonempty(registry.groupingEvidence) || !Array.isArray(registry.cases)) throw new Error("Invalid dataset registry.");
  const ids = new Set(), hashes = new Set(), groups = new Set(), files = new Set();
  for (const c of registry.cases) {
    if (!/^pv-[a-f0-9]{16}$/.test(c.id) || !/^images\/pv-[a-f0-9]{16}\.(jpe?g|png)$/.test(c.file) ||
        !digest(c.sha256) || !/^[a-f0-9]{40}$/.test(c.gitBlobSha1) ||
        c.license !== "CC BY-SA 3.0" || c.licenseUrl !== "https://creativecommons.org/licenses/by-sa/3.0/" ||
        !c.source?.startsWith("https://github.com/spMohanty/PlantVillage-Dataset/blob/") ||
        !nonempty(c.attribution) || !nonempty(c.sourceGroup) || !nonempty(c.species) || !nonempty(c.sourceLabel) ||
        !SPLITS.includes(c.split) || c.annotationStatus !== "unannotated" || c.annotationProvenance !== null ||
        !validConditions(c.conditions))
      throw new Error("Invalid provenance, license, split or metadata for " + (c.id || "unknown image"));
    if (ids.has(c.id) || hashes.has(c.sha256) || groups.has(c.sourceGroup) || files.has(c.file))
      throw new Error("Duplicate image or leaf group: " + c.id);
    ids.add(c.id); hashes.add(c.sha256); groups.add(c.sourceGroup); files.add(c.file);
  }
  return registry.cases;
}
function dimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width*height > MAX_PIXELS)
    throw new Error("Invalid annotation dimensions.");
  return width*height;
}
function layers(instances, size) {
  if (!Array.isArray(instances) || instances.length > 64) throw new Error("Invalid leaf instances.");
  const union = new Uint8Array(size), damage = new Uint8Array(size), seen = new Set();
  const decoded = instances.map(instance => {
    if (!identifier(instance.id) || seen.has(instance.id)) throw new Error("Duplicate or invalid leaf ID.");
    seen.add(instance.id);
    const mask = decodeMask(instance.mask, size), marked = decodeMask(instance.damage, size);
    if (!mask.some(Boolean)) throw new Error("Leaf regions must contain pixels.");
    for (let p = 0; p < size; p++) {
      if (mask[p] && union[p]) throw new Error("Leaf regions must not overlap.");
      if (marked[p] && !mask[p]) throw new Error("Damage must lie inside its leaf.");
      if (mask[p]) union[p] = 1;
      if (marked[p]) damage[p] = 1;
    }
    return { id:instance.id, mask, damage:marked };
  });
  return { instances:decoded, union, damage };
}
function identity(record, entry) {
  if (!entry || record.imageId !== entry.id || record.sourceSha256 !== entry.sha256 || record.split !== entry.split)
    throw new Error("Annotation does not belong to this image or split.");
}
export function readRealAnnotation(record, entry) {
  if (record?.format !== REAL_ANNOTATION) throw new Error("Invalid real annotation format.");
  identity(record, entry);
  const a = record.annotation;
  if (!identifier(a?.id) || !["annotator","adjudicator"].includes(a.role) ||
      a.independent !== true || a.reviewed !== true || typeof record.emptyConfirmed !== "boolean" ||
      !validConditions(record.conditions))
    throw new Error("Independent review and identity are required.");
  const decoded = layers(record.instances, dimensions(record.width, record.height));
  if (!decoded.instances.length && !record.emptyConfirmed) throw new Error("Confirm an empty image explicitly.");
  if (decoded.instances.length && record.emptyConfirmed) throw new Error("A nonempty image cannot be marked empty.");
  return { ...decoded, annotation:a, width:record.width, height:record.height, conditions:record.conditions };
}
export function assertAnnotationOwner(record, entry, actorId) {
  const annotation = readRealAnnotation(record, entry);
  if (!identifier(actorId) || annotation.annotation.role !== "annotator" ||
      annotation.annotation.id.toLowerCase() !== actorId.toLowerCase())
    throw new Error("Only the original annotator may resume this annotation.");
  return annotation;
}
export function makeRealAnnotation(entry, width, height, instances, annotation, emptyConfirmed = false, conditions = entry.conditions) {
  const record = { format:REAL_ANNOTATION, imageId:entry.id, sourceSha256:entry.sha256, split:entry.split,
    width, height, annotation, emptyConfirmed, conditions, instances:instances.map(i => ({
      id:i.id, mask:encodeMask(i.mask), damage:encodeMask(i.damage) })) };
  readRealAnnotation(record, entry);
  return record;
}
// Greedy one-to-one matching measures visible instances, with unmatched regions counted.
export function matchInstances(predicted, truth) {
  if (!Array.isArray(predicted) || !Array.isArray(truth) || predicted.length > 64 || truth.length > 64)
    throw new Error("Invalid instance list.");
  const size=predicted[0]?.length || truth[0]?.length || 0;
  if (size > MAX_PIXELS) throw new Error("Invalid instance dimensions.");
  const owners=new Int16Array(size), leftSize=new Uint32Array(predicted.length), rightSize=new Uint32Array(truth.length);
  const intersections=Array.from({length:predicted.length},() => new Uint32Array(truth.length));
  for (let i=0; i<predicted.length; i++) {
    if (predicted[i].length !== size) throw new Error("Invalid instance dimensions.");
    for (let p=0; p<size; p++) {
      if (![0,1].includes(predicted[i][p])) throw new Error("Invalid instance mask.");
      if (!predicted[i][p]) continue;
      if (owners[p]) throw new Error("Overlapping instance masks.");
      owners[p]=i+1; leftSize[i]++;
    }
  }
  const rightOwners=new Uint8Array(size);
  for (let j=0; j<truth.length; j++) {
    if (truth[j].length !== size) throw new Error("Invalid instance dimensions.");
    for (let p=0; p<size; p++) {
      if (![0,1].includes(truth[j][p])) throw new Error("Invalid instance mask.");
      if (!truth[j][p]) continue;
      if (rightOwners[p]) throw new Error("Overlapping instance masks.");
      rightOwners[p]=1; rightSize[j]++;
      if (owners[p]) intersections[owners[p]-1][j]++;
    }
  }
  const pairs=[];
  for (let i=0; i<predicted.length; i++) for (let j=0; j<truth.length; j++) {
    const intersection=intersections[i][j], union=leftSize[i]+rightSize[j]-intersection;
    if (intersection && union) pairs.push({ i,j,iou:intersection/union });
  }
  pairs.sort((a,b) => b.iou-a.iou || a.i-b.i || a.j-b.j);
  const left = new Set(), right = new Set(), matches = [];
  for (const p of pairs) if (!left.has(p.i) && !right.has(p.j) && p.iou >= .5) {
    left.add(p.i); right.add(p.j); matches.push(p);
  }
  return { matches, matched:matches.length, unmatchedPredicted:predicted.length-left.size, unmatchedTruth:truth.length-right.size };
}
export function reviewRealAnnotations(first, second, entry, adjudicated = null) {
  const a = readRealAnnotation(first, entry), b = readRealAnnotation(second, entry);
  if (a.annotation.role !== "annotator" || b.annotation.role !== "annotator" ||
      a.annotation.id.toLowerCase() === b.annotation.id.toLowerCase() || a.width !== b.width || a.height !== b.height)
    throw new Error("Two distinct annotators must review the same dimensions.");
  const agreement = { foreground:maskMetrics(a.union,b.union), damage:maskMetrics(a.damage,b.damage),
    instances:matchInstances(a.instances.map(i => i.mask), b.instances.map(i => i.mask)) };
  if (!adjudicated) return { agreement, final:null };
  const c = readRealAnnotation(adjudicated, entry);
  if (c.annotation.role !== "adjudicator" || [a,b].some(x => x.annotation.id.toLowerCase() === c.annotation.id.toLowerCase()) ||
      c.width !== a.width || c.height !== a.height) throw new Error("A distinct adjudicator must review the same image.");
  const final = { ...adjudicated, format:REAL_FINAL, review:{ method:"two-blind-plus-adjudication-v1",
    annotators:[a.annotation.id,b.annotation.id], adjudicator:c.annotation.id,
    agreement:{ foreground:agreement.foreground.iou, damage:agreement.damage.iou, instances:agreement.instances.matched } } };
  return { agreement, final };
}
export function readRealFinal(record, entry) {
  if (record?.format !== REAL_FINAL || record.review?.method !== "two-blind-plus-adjudication-v1")
    throw new Error("An adjudicated final annotation is required.");
  const r = record.review, ids = [...(Array.isArray(r.annotators) ? r.annotators : []), r.adjudicator];
  if (r.annotators?.length !== 2 || !ids.every(identifier) || new Set(ids.map(x => x.toLowerCase())).size !== 3 ||
      record.annotation?.id !== r.adjudicator || record.annotation?.role !== "adjudicator")
    throw new Error("Invalid review ownership.");
  return readRealAnnotation({ ...record, format:REAL_ANNOTATION }, entry);
}
export function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a,b) => a-b), n = sorted.length;
  return { count:n, mean:n ? sorted.reduce((a,b) => a+b,0)/n : null,
    median:n ? (sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2 : null };
}
export function summarizeRealScores(scores) {
  const summary = list => ({
    count:list.length, iou:distribution(list.map(s => s.metrics.iou)),
    dice:distribution(list.map(s => s.metrics.dice)), precision:distribution(list.map(s => s.metrics.precision)),
    recall:distribution(list.map(s => s.metrics.recall)),
    failureRate:list.filter(s => s.metrics.iou != null).length
      ? list.filter(s => s.metrics.iou != null && s.metrics.iou < .5).length / list.filter(s => s.metrics.iou != null).length : null
  });
  const categories = {};
  for (const key of ["lighting","background","overlap"]) {
    categories[key] = {};
    for (const value of new Set(scores.map(s => s.conditions?.[key] || "unknown")))
      categories[key][value] = summary(scores.filter(s => (s.conditions?.[key] || "unknown") === value));
  }
  const review = {};
  for (const priority of ["Low","Medium","High"])
    review[priority] = summary(scores.filter(s => s.review === priority));
  return { ...summary(scores), categories, review };
}
