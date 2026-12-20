
const express = require("express");
const { randomUUID } = require("node:crypto");
const db = require("../database/db");
const authenticateToken = require("../middleware/authMiddleware");
const { analyzePlant } = require("../services/plantAI");
const { saveAnalysisLineage } = require("../services/analysisLineage");

const router = express.Router();

router.use(authenticateToken);

// ANALYZE A PLANT
router.post("/:plantId/analyze", (req, res) => {
  const plantId = Number(req.params.plantId);

  if (!Number.isInteger(plantId) || plantId < 1) {
    return res.status(400).json({
      message: "Invalid plant ID."
    });
  }

  const plant = db.prepare(`
    SELECT * FROM plants
    WHERE id = ? AND user_id = ?
  `).get(plantId, req.user.id);

  if (!plant) {
    return res.status(404).json({
      message: "Plant not found."
    });
  }

  const symptoms = req.body?.symptoms || [];

  if (
    !Array.isArray(symptoms) ||
    symptoms.length > 20 ||
    !symptoms.every(item => typeof item === "string" && item.length <= 100)
  ) {
    return res.status(400).json({
      message: "Symptoms must be an array of text values."
    });
  }

  const analysisTime = new Date();
  const analysis = analyzePlant(plant, symptoms, analysisTime);
  const lineageRunId = randomUUID();

  // SAVE RECOMMENDATIONS
  const saveRecommendation = db.prepare(`
    INSERT INTO ai_recommendations (
      plant_id, user_id, category, recommendation
    )
    VALUES (?, ?, ?, ?)
  `);
  const saveAssessment = db.prepare(`
    INSERT INTO plant_memory_events (
      plant_id, user_id, record_type, source_type, summary, event_data,
      confidence, occurred_at
    )
    VALUES (?, ?, 'health_assessment', 'rule_based', ?, ?, NULL, ?)
  `);

  const saveMany = db.transaction((recommendations) => {
    const recommendationIds = [];
    for (const item of recommendations) {
      const saved = saveRecommendation.run(
        plantId,
        req.user.id,
        item.category,
        item.message
      );
      recommendationIds.push(Number(saved.lastInsertRowid));
    }

    const summary = `Rule-based health assessment: ${analysis.healthStatus} (${analysis.healthScore}/100)`;
    const memoryEvent = saveAssessment.run(
      plantId,
      req.user.id,
      summary,
      JSON.stringify({
        healthScore: analysis.healthScore,
        healthStatus: analysis.healthStatus,
        symptoms,
        recommendations: analysis.recommendations,
        lineageRunId
      }),
      analysis.analyzedAt.replace("T", " ").replace("Z", "")
    );
    const memoryEventId = Number(memoryEvent.lastInsertRowid);
    saveAnalysisLineage(db, {
      runId: lineageRunId,
      userId: req.user.id,
      plantId,
      outputEventId: memoryEventId,
      operation: "rule_based_assessment",
      sourceType: "rule_based",
      rulesetVersion: "plantAI-v1",
      inputReferences: { plantId },
      inputSnapshot: {
        plant: {
          id: plant.id,
          name: plant.name,
          species: plant.species,
          sunlightPreference: plant.sunlight_preference,
          wateringIntervalDays: plant.watering_interval_days,
          lastWateredAt: plant.last_watered_at
        },
        symptoms,
        analyzedAt: analysis.analyzedAt
      },
      outputReferences: { memoryEventId, recommendationIds },
      limitations: [
        "Rule-based screening, not a confirmed diagnosis.",
        "Deterministic replay requires the same plant snapshot, symptoms, analysis time, and ruleset version."
      ],
      replayability: "deterministic"
    });
    return memoryEventId;
  });

  const memoryEventId = saveMany(analysis.recommendations);

  res.json({
    message: "Plant analysis completed!",
    plant: {
      id: plant.id,
      name: plant.name,
      species: plant.species
    },
    analysis,
    memoryEventId,
    lineageRunId,
    analysisType: "Rule-based plant care assessment"
  });
});

// GET SAVED AI RECOMMENDATIONS
router.get("/:plantId/recommendations", (req, res) => {
  const plantId = Number(req.params.plantId);

  const plant = db.prepare(`
    SELECT id FROM plants
    WHERE id = ? AND user_id = ?
  `).get(plantId, req.user.id);

  if (!plant) {
    return res.status(404).json({
      message: "Plant not found."
    });
  }

  const recommendations = db.prepare(`
    SELECT * FROM ai_recommendations
    WHERE plant_id = ? AND user_id = ?
    ORDER BY created_at DESC
  `).all(plantId, req.user.id);

  res.json({ recommendations });
});

module.exports = router;
