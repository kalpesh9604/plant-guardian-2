const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateCare } = require("../services/adaptiveCare");
const { comparePlans } = require("../services/careStrategy");
const { researchProfiles, catalog } = require("../services/botanicalLibrary");

test("care review uses explicit linked outcomes and does not infer causation", () => {
  const row = (id, type, data, relatedId = null) => ({ id, type, data, relatedId, kind: "memory", source: "user_reported", at: `2025-01-0${id}`, summary: type });
  const records = [row(1, "health_assessment", { recommendations: [{ message: "Check moisture" }] }),
    row(2, "treatment_performed", {}), row(3, "treatment_outcome", { outcome: "improved" }, 2),
    row(4, "observation", { adaptiveLink: { assessmentId: 1, actionIndex: 0, treatmentId: 2, outcomeId: 3 } }),
    row(5, "observation", { adaptiveLink: { assessmentId: 1, actionIndex: 0, treatmentId: 2, outcomeId: 3 } })];
  const result = evaluateCare(records);
  assert.equal(result.linked.length, 1);
  assert.equal(result.suggestions.length, 0);
  assert.equal(result.resilience.reportedImproved, 1);
  assert.equal(result.resilience.improvementScore, null);
  const scored = evaluateCare([...records, row(6, "treatment_outcome", { outcome: "worsened" }),
    row(7, "treatment_outcome", { outcome: "unclear" })]).resilience;
  assert.equal(scored.improvementScore, 50);
  assert.equal(scored.scoredOutcomes, 2);
});

test("plan ranking accounts for explicit constraints and catalog guidance", () => {
  const a = { name: "A", wateringDays: 7, light: "direct", soil: "", nutrients: "" };
  const b = { ...a, name: "B", light: "bright_indirect" };
  const ranked = comparePlans([a, b], { maxWateringsPerWeek: 1, preferredWateringDays: 7, preferredLight: "direct" }, catalog[0]);
  assert.equal(ranked[0].plan.name, "B");
  assert.equal(comparePlans([a, { ...b, wateringDays: 0 }], {}), null);
  assert.equal(researchProfiles("What light does pothos prefer?")[0].species, "Epipremnum aureum");
});
