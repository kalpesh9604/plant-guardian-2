import { DATASET_FORMAT, readVisionCase, evaluateCases } from "./visionDataset.js";
import { MAX_PIXELS, encodeMask, maskMetrics, segmentLeaves, segmentLeavesV1 } from "./leafVision.js";

export const ANNOTATION_FORMAT = "plant-vision-annotation-v1";
export const IMAGE_FORMAT = "plant-vision-image-v1";
export const VALIDATION_METHOD = "two-annotator-adjudicated-v1";
export const CATEGORY_OPTIONS = {
  lighting: ["even", "low", "high", "mixed", "unknown"],
  background: ["neutral", "complex", "green", "unknown"],
  overlap: ["none", "present", "unknown"],
  angle: ["front", "oblique", "mixed", "unknown"],
  quality: ["clear", "blurred", "noisy", "unknown"],
};
export function validCategories(categories) {
  return !!categories && Object.entries(CATEGORY_OPTIONS).every(([key, values]) => values.includes(categories[key]));
}
export function readBlindImage(record) {
  if (record?.format !== IMAGE_FORMAT || !Number.isInteger(record.width) || !Number.isInteger(record.height) ||
      record.width < 1 || record.height < 1 || record.width * record.height > MAX_PIXELS ||
      record.metadata?.sourceType === "synthetic") throw new Error("Invalid blind photograph record.");
  const size = record.width * record.height;
  const image = readVisionCase({ ...record, format: DATASET_FORMAT, mask: [[0, size]] });
  return { width: image.width, height: image.height, rgba: image.rgba, metadata: image.metadata };
}
export function makeAnnotation(image, mask, metadata, annotation) {
  const record = { format: ANNOTATION_FORMAT, width: image.width, height: image.height,
    rgba: Array.from(image.rgba), mask: encodeMask(mask), metadata: { ...metadata, manuallyReviewed: false }, annotation };
  readAnnotation(record);
  return record;
}
export function readAnnotation(record) {
  if (record?.format !== ANNOTATION_FORMAT || !record.annotation ||
      typeof record.annotation.id !== "string" || !/^[a-zA-Z0-9_-]{2,60}$/.test(record.annotation.id) ||
      !["annotator", "adjudicator"].includes(record.annotation.role) ||
      record.annotation.independent !== true || record.annotation.reviewed !== true ||
      !validCategories(record.metadata?.categories) || record.metadata?.sourceType === "synthetic")
    throw new Error("Annotation needs a valid identity, role, independent review attestation and categories.");
  const image = readVisionCase({ ...record, format: DATASET_FORMAT });
  return { ...image, annotation: record.annotation };
}
function sameImage(a, b) {
  const fields = ["id", "sourceType", "provenance", "license", "attribution", "conditions", "sourceSha256"];
  return a.width === b.width && a.height === b.height &&
    fields.every(key => (a.metadata[key] || "") === (b.metadata[key] || "")) &&
    Object.keys(CATEGORY_OPTIONS).every(key => a.metadata.categories[key] === b.metadata.categories[key]) &&
    a.rgba.every((value, i) => value === b.rgba[i]);
}
export function checkAnnotations(first, second, adjudicated = null) {
  const a = readAnnotation(first), b = readAnnotation(second);
  if (a.annotation.role !== "annotator" || b.annotation.role !== "annotator" ||
      a.annotation.id.toLowerCase() === b.annotation.id.toLowerCase() || !sameImage(a, b))
    throw new Error("Two distinct annotators must review the same image and provenance.");
  const agreement = maskMetrics(a.truth, b.truth);
  if (!adjudicated) return { agreement, finalCase: null };
  const c = readAnnotation(adjudicated);
  if (c.annotation.role !== "adjudicator" || [a,b].some(x => x.annotation.id.toLowerCase() === c.annotation.id.toLowerCase()) ||
      !sameImage(a, c)) throw new Error("A distinct adjudicator must review the same image and provenance.");
  const finalCase = { format: DATASET_FORMAT, width: c.width, height: c.height, rgba: adjudicated.rgba,
    mask: adjudicated.mask, metadata: { ...c.metadata, manuallyReviewed: true,
      validation: { method: VALIDATION_METHOD, annotators: [a.annotation.id, b.annotation.id],
        adjudicator: c.annotation.id, agreementIoU: agreement.iou } } };
  return { agreement, finalCase };
}
export function independentlyValidated(metadata) {
  const v = metadata?.validation;
  return metadata?.manuallyReviewed === true && validCategories(metadata.categories) &&
    v?.method === VALIDATION_METHOD && Array.isArray(v.annotators) && v.annotators.length === 2 &&
    [...v.annotators, v.adjudicator].every(id => typeof id === "string" && /^[a-zA-Z0-9_-]{2,60}$/.test(id)) &&
    new Set([...v.annotators, v.adjudicator].map(id => id.toLowerCase())).size === 3 &&
    (v.agreementIoU === null || (Number.isFinite(v.agreementIoU) && v.agreementIoU >= 0 && v.agreementIoU <= 1));
}
export function compareVersions(record) {
  const image = readVisionCase(record);
  const eligible = image.metadata.sourceType === "synthetic" || independentlyValidated(image.metadata);
  const baseline = segmentLeavesV1(image.rgba, image.width, image.height);
  const current = segmentLeaves(image.rgba, image.width, image.height);
  return { image, baseline, current, eligible,
    baselineMetrics: eligible ? maskMetrics(baseline.mask, image.truth) : null,
    currentMetrics: eligible ? maskMetrics(current.mask, image.truth) : null };
}
export function validationSummary(records, baseline = false) {
  const groups = { synthetic: [], real: [] };
  for (const record of records) {
    const m = readVisionCase(record).metadata;
    groups[m.sourceType === "synthetic" ? "synthetic" : "real"].push(record);
  }
  // Each group is evaluated separately. Unadjudicated real cases are excluded.
  const summarize = list => {
    const eligible = list.filter(r => r.metadata.sourceType === "synthetic" || independentlyValidated(r.metadata));
    // evaluateCases accepts an explicit detector so metrics and review groups use the same version.
    const summary = evaluateCases(eligible, baseline ? segmentLeavesV1 : segmentLeaves);
    const categories = {};
    for (const key of Object.keys(CATEGORY_OPTIONS)) {
      categories[key] = {};
      for (const value of CATEGORY_OPTIONS[key]) {
        const subset = eligible.filter(r => r.metadata.categories?.[key] === value);
        if (subset.length) categories[key][value] = evaluateCases(subset, baseline ? segmentLeavesV1 : segmentLeaves);
      }
    }
    return { ...summary, total: list.length, excluded: list.length - eligible.length, categories };
  };
  return { synthetic: summarize(groups.synthetic), real: summarize(groups.real) };
}
