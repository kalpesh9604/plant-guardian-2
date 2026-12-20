const lightLevels = ["low", "indirect", "bright_indirect", "direct", "unspecified"];
const { reference } = require("./plantIntelligence");

function careContext(records) {
  const care = records.filter(r => r.kind === "care").slice(-5).map(reference);
  const environment = records.filter(r => r.type === "environmental_observation" && r.data.measurement)
    .slice(-5).map(r => ({ ...reference(r), measurement: r.data.measurement }));
  const outcomes = records.filter(r => r.type === "treatment_outcome").slice(-5)
    .map(r => ({ ...reference(r), outcome: r.data.outcome }));
  const missing = [];
  if (!care.length) missing.push("Recent care activities");
  if (!environment.length) missing.push("Environmental observations");
  if (!outcomes.length) missing.push("Reported treatment outcomes");
  return { care, environment, outcomes, missing };
}

function validPlan(plan) {
  return plan && typeof plan.name === "string" && plan.name.trim().length > 0 && plan.name.trim().length <= 120 &&
    Number.isInteger(plan.wateringDays) && plan.wateringDays >= 1 && plan.wateringDays <= 60 &&
    lightLevels.includes(plan.light) && [plan.soil, plan.nutrients].every(v => typeof v === "string" && v.length <= 500);
}
function validPreferences(p) {
  return p && Number.isFinite(p.maxWateringsPerWeek) && p.maxWateringsPerWeek >= 0 && p.maxWateringsPerWeek <= 14 &&
    Number.isInteger(p.preferredWateringDays) && p.preferredWateringDays >= 1 && p.preferredWateringDays <= 60 && lightLevels.includes(p.preferredLight);
}
function comparePlans(plans, preferences, profile = null) {
  if (!Array.isArray(plans) || plans.length < 2 || plans.length > 10 || !plans.every(validPlan) || !validPreferences(preferences)) return null;
  const evaluated = plans.map(plan => {
    const visitsPerWeek = Math.round(700 / plan.wateringDays) / 100;
    const budgetExcess = Math.max(0, visitsPerWeek - preferences.maxWateringsPerWeek);
    const lightMismatch = preferences.preferredLight !== "unspecified" && plan.light !== preferences.preferredLight ? 1 : 0;
    const plantLightReview = profile?.lightCategories?.length && plan.light !== "unspecified" && !profile.lightCategories.includes(plan.light) ? 1 : 0;
    const intervalDifference = Math.abs(plan.wateringDays - preferences.preferredWateringDays);
    return { plan, visitsPerWeek, budgetExcess, lightMismatch, plantLightReview, intervalDifference, reasons: [
      `${visitsPerWeek} estimated watering visits per week at the proposed interval.`,
      budgetExcess ? `Exceeds the entered visit budget by ${budgetExcess.toFixed(2)} per week.` : "Within the entered visit budget.",
      lightMismatch ? "Light differs from the entered preference." : "No light preference mismatch.",
      plantLightReview ? "Light differs from the catalog's broad preference; review the source." : "No catalog light mismatch detected where comparable.",
      `${intervalDifference} days from the preferred interval.`,
      "Soil and nutrient notes are assumptions; biological outcomes are unknown."
    ] };
  });
  evaluated.sort((a, b) => a.budgetExcess - b.budgetExcess || a.plantLightReview - b.plantLightReview || a.lightMismatch - b.lightMismatch || a.intervalDifference - b.intervalDifference);
  return evaluated;
}
module.exports = { lightLevels, validPlan, validPreferences, comparePlans, careContext };
