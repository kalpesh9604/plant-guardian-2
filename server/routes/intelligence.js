const express = require("express");
const db = require("../database/db");
const authenticateToken = require("../middleware/authMiddleware");
const { buildPlantIntelligence, loadHistory } = require("../services/plantIntelligence");
const { buildRelationshipGraph, nodeTypes, relations } = require("../services/plantRelationshipGraph");
const { validPlan, validPreferences, comparePlans, careContext } = require("../services/careStrategy");
const { catalog, findProfiles, researchProfiles } = require("../services/botanicalLibrary");
const { summarizeCollection } = require("../services/collectionIntelligence");
const { actionsFor, evaluateCare } = require("../services/adaptiveCare");
const { saveEvent } = require("../services/plantMemory");
const { validatePlacement, evaluatePlacement } = require("../services/placementReview");

const router = express.Router();
router.use(authenticateToken);
router.use((req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.get("/collection/summary", (req, res) => res.json(summarizeCollection(db, req.user.id)));

router.get("/botanical-library", (req, res) => {
  const query = req.query.q || "";
  if (typeof query !== "string" || query.length > 200) return res.status(400).json({ message: "Invalid search query." });
  const profiles = findProfiles(query);
  const related = profiles.map(p => ({ species: p.species, related: catalog.filter(other =>
    other.species !== p.species && other.family === p.family).map(other => other.species) }));
  res.json({ profiles, related, limitations: "Small curated reference catalog. Similar family or care descriptions do not establish identical needs." });
});

router.get("/research", (req, res) => {
  const query = req.query.q;
  if (typeof query !== "string" || !query.trim() || query.length > 200) return res.status(400).json({ message: "Enter a question of up to 200 characters." });
  const stop = new Set(["what", "which", "does", "with", "that", "their", "about", "plant", "plants", "have", "from", "need", "needs", "the", "and", "for", "how"]);
  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 2 && !stop.has(t));
  const matches = researchProfiles(query);
  const notes = db.prepare(`SELECT id, plant_id, summary, event_data FROM plant_memory_events
    WHERE user_id = ? AND json_extract(event_data, '$.evidence') IS NOT NULL ORDER BY id DESC LIMIT 300`).all(req.user.id)
    .map(row => ({ ...row, evidence: JSON.parse(row.event_data).evidence }))
    .filter(row => terms.some(t => `${row.summary} ${row.evidence.subjectName}`.toLowerCase().includes(t)));
  res.json({ profiles: matches, notes: notes.map(({ event_data: _data, ...note }) => note),
    limitations: "Retrieval uses keyword matching in the local catalog and your unverified source notes. It cannot establish a diagnosis or resolve conflicting studies." });
});

router.get("/plants/:plantId", (req, res) => {
  const id = Number(req.params.plantId);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Invalid plant ID." });
  const plant = db.prepare("SELECT id, user_id, name, species FROM plants WHERE id = ? AND user_id = ?").get(id, req.user.id);
  if (!plant) return res.status(404).json({ message: "Plant not found." });
  res.json(buildPlantIntelligence(db, plant));
});

router.get("/collection", (req, res) => {
  const after = req.query.after === undefined ? 0 : Number(req.query.after);
  if (!Number.isSafeInteger(after) || after < 0) return res.status(400).json({ message: "Invalid collection cursor." });
  const plants = db.prepare(`SELECT id, user_id, name, species FROM plants
    WHERE user_id = ? AND status = 'active' AND id > ? ORDER BY id LIMIT 26`).all(req.user.id, after);
  const page = plants.slice(0, 25);
  const entries = page.map(plant => {
    const state = buildPlantIntelligence(db, plant);
    return { plant: state.plant, current: state.current, anomalies: state.anomalies,
      missing: state.missing, history: state.history };
  });
  res.json({ entries, nextAfter: plants.length > 25 ? page[page.length - 1].id : null });
});

function ownedPlant(id, userId) {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  return db.prepare("SELECT id FROM plants WHERE id = ? AND user_id = ?").get(id, userId);
}

router.get("/plants/:plantId/placement-reviews", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const plant = db.prepare("SELECT species FROM plants WHERE id = ? AND user_id = ?").get(id, req.user.id);
  const rows = db.prepare(`SELECT id, occurred_at, json_extract(event_data, '$.placementReview') AS review
    FROM plant_memory_events WHERE plant_id = ? AND user_id = ?
    AND json_type(event_data, '$.placementReview') = 'object' ORDER BY id DESC LIMIT 20`).all(id, req.user.id);
  res.json({ reviews: rows.map(r => ({ id: r.id, at: r.occurred_at, ...evaluatePlacement(JSON.parse(r.review), plant.species) })) });
});
router.post("/plants/:plantId/placement-reviews", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const review = validatePlacement(req.body);
  if (!review) return res.status(400).json({ message: "Enter valid locations and optional target ranges." });
  const eventId = saveEvent(db, { plantId: id, userId: req.user.id, recordType: "observation",
    sourceType: "user_reported", summary: "Placement comparison recorded", eventData: { placementReview: review } });
  res.status(201).json({ eventId });
});

router.get("/plants/:plantId/care-evidence", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const history = loadHistory(db, id, req.user.id);
  const options = history.records.filter(r => r.kind === "memory");
  return res.json({ ...evaluateCare(history.records), truncated: history.truncated,
    assessments: options.filter(r => ["diagnosis", "health_assessment"].includes(r.type)).map(r => ({ ...referenceForCare(r), actions: actionsFor(r) })).filter(r => r.actions.length),
    treatments: options.filter(r => r.type === "treatment_performed").map(referenceForCare),
    outcomes: options.filter(r => r.type === "treatment_outcome").map(r => ({ ...referenceForCare(r), relatedId: r.relatedId })) });
});

function referenceForCare(row) { return { id: row.id, summary: row.summary, at: row.at }; }

router.post("/plants/:plantId/care-evidence", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const { assessmentId, actionIndex, treatmentId, outcomeId } = req.body || {};
  if (![assessmentId, treatmentId, outcomeId].every(v => Number.isSafeInteger(v) && v > 0) ||
      !Number.isSafeInteger(actionIndex) || actionIndex < 0) return res.status(400).json({ message: "Select valid evidence records." });
  const history = loadHistory(db, id, req.user.id).records.filter(r => r.kind === "memory");
  const assessment = history.find(r => r.id === assessmentId && ["diagnosis", "health_assessment"].includes(r.type));
  const treatment = history.find(r => r.id === treatmentId && r.type === "treatment_performed");
  const outcome = history.find(r => r.id === outcomeId && r.type === "treatment_outcome" && r.relatedId === treatmentId);
  const action = actionsFor(assessment)[actionIndex];
  const time = value => Date.parse(value?.replace(" ", "T").replace(/Z?$/, "Z"));
  if (!action || !treatment || !outcome || !Number.isFinite(time(outcome.at)) ||
      !Number.isFinite(time(treatment.at)) || !Number.isFinite(time(assessment.at)) ||
      time(treatment.at) < time(assessment.at) || time(outcome.at) < time(treatment.at)) {
    return res.status(400).json({ message: "Select a recorded action, treatment and its later outcome for this plant." });
  }
  const eventId = saveEvent(db, { plantId: id, userId: req.user.id, recordType: "observation", sourceType: "user_reported",
    summary: "Care recommendation outcome linked", eventData: { adaptiveLink: { assessmentId, actionIndex, treatmentId, outcomeId } } });
  res.status(201).json({ eventId });
});

router.get("/plants/:plantId/report", (req, res) => {
  const id = Number(req.params.plantId);
  const plant = Number.isSafeInteger(id) && db.prepare("SELECT id, user_id, name, species FROM plants WHERE id = ? AND user_id = ?").get(id, req.user.id);
  if (!plant) return res.status(404).json({ message: "Plant not found." });
  const history = loadHistory(db, id, req.user.id);
  const graph = buildRelationshipGraph(plant, history.records);
  const profile = catalog.find(p => p.species.toLowerCase() === plant.species?.trim().toLowerCase()) || null;
  const scenarios = db.prepare(`SELECT name, plan, assumptions, created_at FROM plant_care_scenarios
    WHERE plant_id = ? AND user_id = ? ORDER BY id DESC LIMIT 20`).all(id, req.user.id)
    .map(s => ({ ...s, plan: JSON.parse(s.plan) }));
  res.json({ generatedAt: new Date().toISOString(), state: buildPlantIntelligence(db, plant),
    care: evaluateCare(history.records), graph, profile, scenarios,
    visualReports: history.records.filter(r => r.data.visualComparison).slice(-10).map(r => r.data.visualComparison),
    limitations: "Report uses available recorded history. Scenarios are hypothetical and do not establish outcomes." });
});

router.post("/plants/:plantId/compare-plans", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const plant = db.prepare("SELECT species FROM plants WHERE id = ? AND user_id = ?").get(id, req.user.id);
  const profile = catalog.find(p => p.species.toLowerCase() === plant.species?.trim().toLowerCase()) || null;
  const ranked = comparePlans(req.body?.plans, req.body?.preferences, profile);
  if (!ranked) return res.status(400).json({ message: "Enter valid plans and preferences." });
    const history = loadHistory(db, id, req.user.id);
    res.json({ ranked, context: careContext(history.records), contextTruncated: history.truncated,
      profile: profile ? { species: profile.species, light: profile.light, url: profile.url } : null,
    ruleVersion: "constraint-ranking-v1", limitations: "Ranks logistical fit and broad catalog light guidance. Plant health outcomes are unknown." });
});

router.get("/plants/:plantId/scenarios", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const rows = db.prepare(`SELECT id, name, plan, assumptions, created_at FROM plant_care_scenarios
    WHERE plant_id = ? AND user_id = ? ORDER BY id DESC LIMIT 100`).all(id, req.user.id);
  res.json({ scenarios: rows.map(row => ({ ...row, plan: JSON.parse(row.plan) })) });
});

router.post("/plants/:plantId/scenarios", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const { plan, assumptions } = req.body || {};
  if (!validPlan(plan) || typeof assumptions !== "string" || !assumptions.trim() || assumptions.length > 2000) {
    return res.status(400).json({ message: "Provide a valid plan and simulation assumptions." });
  }
  const clean = { name: plan.name.trim(), wateringDays: plan.wateringDays, light: plan.light, soil: plan.soil, nutrients: plan.nutrients };
  const result = db.prepare("INSERT INTO plant_care_scenarios(plant_id,user_id,name,plan,assumptions) VALUES (?,?,?,?,?)")
    .run(id, req.user.id, clean.name, JSON.stringify(clean), assumptions.trim());
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

router.get("/plants/:plantId/scenarios/:scenarioId/observations", (req, res) => {
  const id = Number(req.params.plantId), scenarioId = Number(req.params.scenarioId);
  if (!ownedPlant(id, req.user.id) || !Number.isSafeInteger(scenarioId)) return res.status(404).json({ message: "Scenario not found." });
  const scenario = db.prepare("SELECT created_at FROM plant_care_scenarios WHERE id = ? AND plant_id = ? AND user_id = ?").get(scenarioId, id, req.user.id);
  if (!scenario) return res.status(404).json({ message: "Scenario not found." });
  const observations = db.prepare(`SELECT id, record_type, source_type, summary, occurred_at FROM plant_memory_events
    WHERE plant_id = ? AND user_id = ? AND julianday(occurred_at) > julianday(?)
      AND record_type IN ('observation','growth_milestone','environmental_observation','treatment_outcome')
    ORDER BY julianday(occurred_at) DESC LIMIT 50`).all(id, req.user.id, scenario.created_at);
  res.json({ observations, limitations: "Later observations are independent records. They do not establish that the scenario was followed." });
});

router.get("/plants/:plantId/graph", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const plant = db.prepare("SELECT species FROM plants WHERE id = ? AND user_id = ?").get(id, req.user.id);
  const history = loadHistory(db, id, req.user.id);
  res.json({ ...buildRelationshipGraph(plant, history.records), historyTruncated: history.truncated });
});

router.post("/plants/:plantId/graph", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const { from, to, relation, citation } = req.body || {};
  const validNode = n => n && nodeTypes.includes(n.type) && typeof n.name === "string" && n.name.trim().length > 0 && n.name.trim().length <= 160;
  if (!validNode(from) || !validNode(to) || !relations.includes(relation) ||
      (from.type === to.type && from.name.trim().toLowerCase() === to.name.trim().toLowerCase()) ||
      typeof citation?.title !== "string" || !citation.title.trim() || citation.title.length > 240 ||
      typeof citation?.url !== "string" || citation.url.length > 2048) {
    return res.status(400).json({ message: "Provide two valid nodes, a relationship and a source citation." });
  }
  let url;
  try { url = new URL(citation.url); } catch { return res.status(400).json({ message: "Invalid source URL." }); }
  if (url.protocol !== "https:" || url.username || url.password) return res.status(400).json({ message: "Use a public HTTPS source URL." });
  const link = { from: { type: from.type, name: from.name.trim() }, to: { type: to.type, name: to.name.trim() },
    relation, citation: { title: citation.title.trim(), url: url.toString() } };
  const eventId = saveEvent(db, { plantId: id, userId: req.user.id, recordType: "observation", sourceType: "user_reported",
    summary: `Source-linked relationship: ${link.from.name} ${relation} ${link.to.name}`.slice(0, 500), eventData: { graphLink: link } });
  res.status(201).json({ eventId });
});

router.get("/plants/:plantId/visual-comparisons", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const rows = db.prepare(`SELECT id, summary, event_data, occurred_at FROM plant_memory_events
    WHERE plant_id = ? AND user_id = ? AND record_type = 'observation'
      AND json_extract(event_data, '$.visualComparison') IS NOT NULL
    ORDER BY id DESC LIMIT 50`).all(id, req.user.id);
  res.json({ reports: rows.map(row => ({ ...row, comparison: JSON.parse(row.event_data).visualComparison })) });
});

router.post("/plants/:plantId/visual-comparisons", (req, res) => {
  const id = Number(req.params.plantId);
  if (!ownedPlant(id, req.user.id)) return res.status(404).json({ message: "Plant not found." });
  const { beforeId, afterId, notes, regions } = req.body || {};
  if (![beforeId, afterId].every(value => Number.isSafeInteger(value) && value > 0) || beforeId === afterId ||
      typeof notes !== "string" || !notes.trim() || notes.length > 2000) {
    return res.status(400).json({ message: "Select two different photos and enter comparison notes." });
  }
  const find = db.prepare("SELECT id, created_at FROM plant_photos WHERE id = ? AND plant_id = ? AND user_id = ?");
  const before = find.get(beforeId, id, req.user.id);
  const after = find.get(afterId, id, req.user.id);
  if (!before || !after || before.created_at >= after.created_at) {
    return res.status(400).json({ message: "Select owned photos with distinct dates in chronological order." });
  }
  const validRegion = r => r && [r.x, r.y, r.width, r.height].every(Number.isFinite) &&
    r.x >= 0 && r.y >= 0 && r.width >= 1 && r.height >= 1 && r.x + r.width <= 100 && r.y + r.height <= 100;
  if (regions != null && (!Array.isArray(regions) || regions.length !== 2 || !regions.every(validRegion))) {
    return res.status(400).json({ message: "Invalid image regions." });
  }
  const eventId = saveEvent(db, { plantId: id, userId: req.user.id, recordType: "observation",
    sourceType: "user_reported", summary: "Visual growth comparison", eventData: {
      visualComparison: { beforeId, afterId, beforeAt: before.created_at, afterAt: after.created_at, notes: notes.trim(),
        regions: regions?.map(({ x, y, width, height }) => ({ x, y, width, height })) || null }
    } });
  res.status(201).json({ eventId });
});

module.exports = router;
