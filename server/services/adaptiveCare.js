const { reference } = require("./plantIntelligence");

function actionsFor(row) {
  const actions = row?.data?.analysis?.recommendedActions || row?.data?.recommendations || [];
  return Array.isArray(actions) ? actions.map(a => a?.action || a?.message).filter(x => typeof x === "string") : [];
}
function evaluateCare(records) {
  const byId = new Map(records.filter(r => r.kind === "memory").map(r => [r.id, r]));
  const linked = [], groups = new Map();
  for (const row of records) {
    const link = row.data.adaptiveLink;
    if (!link) continue;
    const assessment = byId.get(link.assessmentId), treatment = byId.get(link.treatmentId), outcome = byId.get(link.outcomeId);
    const action = actionsFor(assessment)[link.actionIndex];
    if (!action || treatment?.type !== "treatment_performed" || outcome?.type !== "treatment_outcome" || outcome.relatedId !== treatment.id) continue;
    const item = { action, outcome: outcome.data.outcome, assessment: reference(assessment), treatment: reference(treatment), outcomeRecord: reference(outcome) };
    if (linked.some(x => x.outcomeRecord.id === outcome.id && x.action === action)) continue;
    linked.push(item);
    const key = action.trim().toLowerCase();
    const group = groups.get(key) || { action, outcomes: [], evidence: [] };
    group.outcomes.push(outcome.data.outcome); group.evidence.push(reference(outcome)); groups.set(key, group);
  }
  const suggestions = [...groups.values()].filter(g => g.outcomes.length >= 2).map(g => ({ ...g,
    improved: g.outcomes.filter(x => x === "improved").length,
    suggestion: "Review this action alongside the recorded outcomes before repeating it. Reports do not establish effectiveness." }));
  const outcomes = records.filter(r => r.type === "treatment_outcome" && r.source === "user_reported");
  const stressDates = new Set();
  const symptomDates = new Map();
  for (const row of records) {
    const signs = row.data.userReportedSymptoms || row.data.symptoms;
    if (Array.isArray(signs) && signs.length) {
      const date = row.at.slice(0, 10);
      stressDates.add(date);
      for (const sign of signs.filter(s => typeof s === "string" && s.trim())) {
        const key = sign.trim().toLowerCase();
        const dates = symptomDates.get(key) || new Set();
        dates.add(date); symptomDates.set(key, dates);
      }
    }
  }
  const improved = outcomes.filter(r => r.data.outcome === "improved");
  const scored = outcomes.filter(r => ["improved", "no_change", "worsened"].includes(r.data.outcome));
  const improvementScore = scored.length >= 2 ? Math.round(improved.length / scored.length * 100) : null;
  const timestamp = at => Date.parse(at?.replace(" ", "T").replace(/Z?$/, "Z"));
  const intervals = improved.flatMap(outcome => {
    const treatment = byId.get(outcome.relatedId);
    const days = (timestamp(outcome.at) - timestamp(treatment?.at)) / 86400000;
    return treatment?.type === "treatment_performed" && Number.isFinite(days) && days >= 0
      ? [{ days: Math.round(days * 10) / 10, outcome: reference(outcome), treatment: reference(treatment) }] : [];
  });
  return { linked, suggestions, resilience: {
    symptomReportDates: stressDates.size, reportedOutcomes: outcomes.length, reportedImproved: improved.length,
    improvementScore, scoredOutcomes: scored.length,
    scoreExplanation: "Reported improvement score is the percentage of clear outcomes marked improved. Unclear outcomes are excluded. At least two clear outcomes are required.",
    recurringSymptoms: [...symptomDates].filter(([, dates]) => dates.size >= 2).map(([symptom, dates]) => ({ symptom, dates: dates.size })),
    reportedImprovementIntervals: intervals,
    evidence: outcomes.slice(-10).map(reference),
    interpretation: outcomes.length >= 2 ? "Compare reported recovery outcomes and recurring symptom dates over time." : "Too few outcome reports to assess recovery consistency."
  }, limitations: "These are reported patterns, not causal effects or a validated biological resilience score." };
}
module.exports = { actionsFor, evaluateCare };
