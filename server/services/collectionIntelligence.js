const { loadHistory, reference } = require("./plantIntelligence");
const { catalog } = require("./botanicalLibrary");

function estimateWorkload(plants, now = Date.now()) {
  const day = 86400000, end = now + 7 * day;
  const entries = plants.map(p => {
    const raw = p.last_watered_at;
    const last = raw ? Date.parse(raw.includes("T") ? raw : raw.replace(" ", "T") + "Z") : NaN;
    const interval = p.watering_interval_days;
    if (!Number.isFinite(last) || last > now || !Number.isInteger(interval) || interval < 1 || interval > 365)
      return { id: p.id, name: p.name, visits: null, nextDue: null, overdue: false };
    const due = last + interval * day, first = Math.max(now, due);
    return { id: p.id, name: p.name, nextDue: new Date(due).toISOString(), overdue: due <= now,
      visits: first >= end ? 0 : Math.ceil((end - first) / (interval * day)) };
  });
  return { days: 7, estimatedVisits: entries.reduce((sum, e) => sum + (e.visits || 0), 0),
    overduePlants: entries.filter(e => e.overdue).length, unknownPlants: entries.filter(e => e.visits == null).length,
    entries, limitations: "Schedule estimate assumes one visit per interval after the next due date. Check soil before watering." };
}
function summarizeCollection(db, userId) {
  const plants = db.prepare(`SELECT id, name, species, last_watered_at, watering_interval_days FROM plants
    WHERE user_id = ? AND status = 'active' ORDER BY id LIMIT 201`).all(userId);
  const groups = new Map(), care = new Map(), trends = [], requirements = new Map();
  const families = new Map(), speciesGroups = new Map(), growthTimeline = [];
  let uncategorized = 0, careRecords = 0, growthRecords = 0;
  let limitedHistory = false;
  const add = (map, key, item) => { const list = map.get(key) || []; list.push(item); map.set(key, list); };
  for (const plant of plants.slice(0, 200)) {
    const history = loadHistory(db, plant.id, userId);
    limitedHistory ||= history.truncated;
    const signs = new Set();
    for (const row of history.records) {
      const symptoms = row.data.userReportedSymptoms || row.data.symptoms;
      if (Array.isArray(symptoms) && ["diagnosis", "health_assessment"].includes(row.type)) {
        for (const sign of symptoms.filter(x => typeof x === "string")) signs.add(sign.trim().toLowerCase());
      }
      if (row.kind === "care") { add(care, row.type, plant.id); careRecords++; }
      if (row.type === "growth_milestone") {
        growthRecords++;
        growthTimeline.push({ plantId: plant.id, name: plant.name, at: row.at, summary: row.summary, evidence: reference(row) });
      }
    }
    for (const sign of signs) if (sign) add(groups, sign, { id: plant.id, name: plant.name });
    const assessments = history.records.filter(r => r.type === "health_assessment" && r.source === "rule_based" && Number.isFinite(r.data.healthScore));
    if (assessments.length >= 2) {
      const first = assessments.at(-2), last = assessments.at(-1);
      trends.push({ plantId: plant.id, name: plant.name, previous: first.data.healthScore, current: last.data.healthScore,
        evidence: [reference(first), reference(last)] });
    }
    const profile = catalog.find(p => p.species.toLowerCase() === plant.species?.trim().toLowerCase());
    if (profile) {
      const item = { id: plant.id, name: plant.name, source: profile.url };
      add(requirements, profile.light, item);
      add(families, profile.family, item);
      add(speciesGroups, profile.species, item);
    } else uncategorized++;
  }
  growthTimeline.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const achievements = [
    ...(careRecords ? ["First care record"] : []),
    ...(growthRecords ? ["Growth milestone recorded"] : []),
    ...(speciesGroups.size >= 3 ? ["Three documented species"] : [])
  ];
  return { sharedSymptoms: [...groups].filter(([, p]) => p.length > 1).map(([symptom, plants]) => ({ symptom, plants })),
    workload: estimateWorkload(plants.slice(0, 200)),
    diversity: { documentedSpecies: speciesGroups.size, documentedFamilies: families.size, uncategorized,
      families: [...families].map(([family, plants]) => ({ family, plants })),
      similarSpecies: [...speciesGroups].filter(([, p]) => p.length > 1).map(([species, plants]) => ({ species, plants })) },
    growthTimeline: growthTimeline.slice(0, 10), achievements,
    carePatterns: [...care].map(([type, ids]) => ({ type, records: ids.length, plants: new Set(ids).size })), trends,
    sharedRequirements: [...requirements].filter(([, p]) => p.length > 1).map(([light, plants]) => ({ light, plants })),
    plantsReviewed: Math.min(200, plants.length), truncated: plants.length > 200 || limitedHistory,
    limitations: "Shared symptoms and care patterns do not establish a shared disease or cause. Scores are rule-based screening values." };
}
module.exports = { summarizeCollection, estimateWorkload };
