import { BASELINE_VERSION, MAX_PIXELS, VISION_VERSION, decodeMask, encodeMask, maskMetrics, segmentLeaves, segmentLeavesV1 } from "./leafVision.js";

export const DATASET_FORMAT = "plant-vision-case-v1";
const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
export function makeVisionCase(image, mask, metadata) {
  const record = { format: DATASET_FORMAT, width: image.width, height: image.height,
    rgba: Array.from(image.rgba), mask: encodeMask(mask), metadata: { ...metadata } };
  readVisionCase(record);
  return record;
}
export function readVisionCase(record) {
  if (!record || record.format !== DATASET_FORMAT || !Number.isInteger(record.width) || !Number.isInteger(record.height) ||
      record.width < 1 || record.height < 1 || record.width * record.height > MAX_PIXELS ||
      !Array.isArray(record.rgba) || record.rgba.length !== record.width * record.height * 4 ||
      record.rgba.some(v => !Number.isInteger(v) || v < 0 || v > 255)) throw new Error("Invalid evaluation image.");
  const m = record.metadata;
  if (!m || !text(m.id, 100) || !["synthetic", "user_provided", "licensed"].includes(m.sourceType) ||
      !text(m.provenance, 500) || !text(m.license, 200) || !text(m.conditions, 300) ||
      typeof m.manuallyReviewed !== "boolean" || (m.sourceType === "licensed" && !text(m.attribution, 500)))
    throw new Error("Evaluation case needs provenance, license, conditions and review status.");
  return { width: record.width, height: record.height, rgba: Uint8ClampedArray.from(record.rgba),
    truth: decodeMask(record.mask, record.width * record.height), metadata: m };
}
export function evaluateCase(record, detector = segmentLeaves) {
  const image = readVisionCase(record);
  const result = detector(image.rgba, image.width, image.height);
  const metrics = image.metadata.sourceType === "synthetic" || image.metadata.manuallyReviewed
    ? maskMetrics(result.mask, image.truth) : null;
  return { id: image.metadata.id, sourceType: image.metadata.sourceType, manuallyReviewed: image.metadata.manuallyReviewed,
    review: result.review, warnings: result.warnings, quality: result.quality, coverage: result.coverage,
    categories: image.metadata.categories || null, metrics,
    foreground: image.truth.reduce((a,b) => a+b, 0), predicted: result.mask.reduce((a,b) => a+b, 0) };
}
export function evaluateCases(records, detector = segmentLeaves) {
  const cases = records.map(record => evaluateCase(record, detector));
  const eligible = cases.filter(c => c.sourceType === "synthetic" || c.manuallyReviewed);
  const positive = eligible.filter(c => c.foreground > 0);
  const negative = eligible.filter(c => c.foreground === 0);
  const mean = key => {
    const values = eligible.map(c => c.metrics?.[key]).filter(v => v != null);
    return values.length ? values.reduce((a,b) => a+b, 0) / values.length : null;
  };
  const reviewGroups = ["Low", "Medium", "High"].map(review => {
    const group = positive.filter(c => c.review === review);
    return { review, count: group.length, meanIoU: group.length ? group.reduce((a,c) => a+c.metrics.iou, 0) / group.length : null,
      successful: group.filter(c => c.metrics.iou >= .5).length };
  });
  return { version: detector === segmentLeavesV1 ? BASELINE_VERSION : VISION_VERSION, count: cases.length, evaluatedCases: eligible.length,
    unreviewedExcluded: cases.length - eligible.length, positiveCases: positive.length,
    mean: { iou: mean("iou"), dice: mean("dice"), precision: mean("precision"), recall: mean("recall") },
    failureRate: positive.length ? positive.filter(c => c.metrics.iou < .5).length / positive.length : null,
    negativeCases: negative.length, negativeFalsePositives: negative.length ? negative.filter(c => c.predicted > 0).length : null,
    reviewGroups, cases,
    limitations: "Aggregates include synthetic or manually reviewed cases. Means exclude undefined denominators. Failure is IoU below 0.5 on nonempty truth. Review priority is ordinal and uncalibrated." };
}
