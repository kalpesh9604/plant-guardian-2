const express = require("express");
const db = require("../database/db");
const authenticateToken = require("../middleware/authMiddleware");
const { parseLineage } = require("../services/analysisLineage");
const { analyzePlant } = require("../services/plantAI");
const { randomUUID } = require("node:crypto");

const router = express.Router();
router.use(authenticateToken);

const lineageFields = `
  run_id, user_id, plant_id, output_event_id, operation, source_type,
  provider, model, ruleset_version, prompt_version, input_references,
  input_snapshot, output_references, limitations, replayability, created_at
`;

router.get("/", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const plantId = req.query.plantId === undefined ? null : Number(req.query.plantId);
  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  if (
    (plantId !== null && (!Number.isSafeInteger(plantId) || plantId < 1)) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50
  ) {
    return res.status(400).json({
      code: "INVALID_LINEAGE_QUERY",
      message: "Provide a valid plantId and a limit between 1 and 50.",
      requestId: req.requestId
    });
  }

  const rows = plantId === null
    ? db.prepare(`
        SELECT ${lineageFields}
        FROM analysis_lineage
        WHERE user_id = ?
        ORDER BY created_at DESC, run_id DESC
        LIMIT ?
      `).all(req.user.id, limit)
    : db.prepare(`
        SELECT ${lineageFields}
        FROM analysis_lineage
        WHERE user_id = ? AND plant_id = ?
        ORDER BY created_at DESC, run_id DESC
        LIMIT ?
      `).all(req.user.id, plantId, limit);

  res.json({ lineage: rows.map(parseLineage) });
});

router.get("/chat", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return res.status(400).json({
      code: "INVALID_LINEAGE_QUERY",
      message: "Provide a limit between 1 and 50.",
      requestId: req.requestId
    });
  }
  const rows = db.prepare(`
    SELECT run_id, user_id, session_id, user_message_id, assistant_message_id,
           provider, model, prompt_version, input_references, input_snapshot,
           output_references, limitations, replayability, created_at
    FROM ai_chat_lineage
    WHERE user_id = ?
    ORDER BY created_at DESC, run_id DESC
    LIMIT ?
  `).all(req.user.id, limit);
  res.json({ lineage: rows.map(parseChatLineage) });
});

router.get("/chat/:runId", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!isUuid(req.params.runId)) {
    return res.status(400).json({
      code: "INVALID_LINEAGE_ID",
      message: "Invalid chat lineage ID.",
      requestId: req.requestId
    });
  }
  const row = db.prepare(`
    SELECT run_id, user_id, session_id, user_message_id, assistant_message_id,
           provider, model, prompt_version, input_references, input_snapshot,
           output_references, limitations, replayability, created_at
    FROM ai_chat_lineage
    WHERE run_id = ? AND user_id = ?
  `).get(req.params.runId, req.user.id);
  if (!row) {
    return res.status(404).json({
      code: "LINEAGE_NOT_FOUND",
      message: "Chat lineage was not found.",
      requestId: req.requestId
    });
  }
  res.json({ lineage: parseChatLineage(row) });
});

router.post("/:runId/replay", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!isUuid(req.params.runId)) {
    return res.status(400).json({
      code: "INVALID_LINEAGE_ID",
      message: "Invalid analysis lineage ID.",
      requestId: req.requestId
    });
  }

  const row = db.prepare(`
    SELECT ${lineageFields}
    FROM analysis_lineage
    WHERE run_id = ? AND user_id = ?
  `).get(req.params.runId, req.user.id);
  if (!row) {
    return res.status(404).json({
      code: "LINEAGE_NOT_FOUND",
      message: "Analysis lineage was not found.",
      requestId: req.requestId
    });
  }

  const lineage = parseLineage(row);
  if (
    lineage.operation !== "rule_based_assessment" ||
    lineage.source_type !== "rule_based" ||
    lineage.ruleset_version !== "plantAI-v1" ||
    lineage.replayability !== "deterministic"
  ) {
    return res.status(409).json({
      code: "REPLAY_NOT_SUPPORTED",
      message: "This assessment can be traced but cannot be replayed deterministically.",
      requestId: req.requestId
    });
  }

  const snapshot = lineage.input_snapshot;
  const plantSnapshot = snapshot.plant;
  const analyzedAt = Date.parse(snapshot.analyzedAt);
  if (
    !plantSnapshot ||
    !Array.isArray(snapshot.symptoms) ||
    !snapshot.symptoms.every(item => typeof item === "string") ||
    !Number.isFinite(analyzedAt)
  ) {
    return res.status(409).json({
      code: "REPLAY_INPUT_INVALID",
      message: "Saved inputs are incomplete; no replay was performed.",
      requestId: req.requestId
    });
  }

  const event = db.prepare(`
    SELECT event_data
    FROM plant_memory_events
    WHERE id = ? AND plant_id = ? AND user_id = ?
  `).get(lineage.output_event_id, lineage.plant_id, req.user.id);
  if (!event) {
    return res.status(409).json({
      code: "REPLAY_OUTPUT_MISSING",
      message: "The saved assessment output is unavailable; no replay was performed.",
      requestId: req.requestId
    });
  }

  const savedOutput = JSON.parse(event.event_data);
  if (
    !Number.isFinite(savedOutput.healthScore) ||
    typeof savedOutput.healthStatus !== "string" ||
    !Array.isArray(savedOutput.recommendations)
  ) {
    return res.status(409).json({
      code: "REPLAY_OUTPUT_INVALID",
      message: "The saved assessment output is incomplete; no replay was performed.",
      requestId: req.requestId
    });
  }

  const original = {
    healthScore: savedOutput.healthScore,
    healthStatus: savedOutput.healthStatus,
    recommendations: savedOutput.recommendations,
    analyzedAt: snapshot.analyzedAt
  };
  const replayed = analyzePlant({
    id: plantSnapshot.id,
    name: plantSnapshot.name,
    species: plantSnapshot.species,
    sunlight_preference: plantSnapshot.sunlightPreference,
    watering_interval_days: plantSnapshot.wateringIntervalDays,
    last_watered_at: plantSnapshot.lastWateredAt
  }, snapshot.symptoms, new Date(analyzedAt));

  res.json({
    runId: lineage.run_id,
    replayability: "deterministic",
    reproduced: JSON.stringify(original) === JSON.stringify(replayed),
    original,
    replayed,
    limitations: lineage.limitations
  });
});

router.get("/:runId", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!isUuid(req.params.runId)) {
    return res.status(400).json({
      code: "INVALID_LINEAGE_ID",
      message: "Invalid analysis lineage ID.",
      requestId: req.requestId
    });
  }

  const row = db.prepare(`
    SELECT ${lineageFields}
    FROM analysis_lineage
    WHERE run_id = ? AND user_id = ?
  `).get(req.params.runId, req.user.id);
  if (!row) {
    return res.status(404).json({
      code: "LINEAGE_NOT_FOUND",
      message: "Analysis lineage was not found.",
      requestId: req.requestId
    });
  }

  res.json({ lineage: parseLineage(row) });
});

module.exports = router;

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function parseChatLineage(row) {
  if (!row) return null;
  return {
    ...row,
    input_references: JSON.parse(row.input_references),
    input_snapshot: JSON.parse(row.input_snapshot),
    output_references: JSON.parse(row.output_references),
    limitations: JSON.parse(row.limitations)
  };
}
