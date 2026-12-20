const express = require("express");
const multer = require("multer");
const db = require("../database/db");
const authenticateToken = require("../middleware/authMiddleware");
const { savePhoto, saveEvent, savePhotoAndEvent } = require("../services/plantMemory");

const router = express.Router();
const PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const categories = [
  "all",
  "health",
  "diagnoses",
  "treatments",
  "growth",
  "observations",
  "evidence",
  "root_zone",
  "soil",
  "care",
  "photos"
];
const userRecordTypes = new Set([
  "observation",
  "growth_milestone",
  "environmental_observation",
  "treatment_performed",
  "treatment_outcome"
]);
const lifecycleStages = new Set([
  "germination",
  "seedling",
  "vegetative",
  "budding",
  "flowering",
  "fruiting",
  "dormancy",
  "senescence",
  "propagation",
  "other"
]);
const observationContexts = new Set([
  "general",
  "leaf_movement",
  "light_response",
  "flowering",
  "seasonal_change",
  "root_zone",
  "evidence_note",
  "other"
]);
const evidenceSubjectTypes = new Set([
  "species",
  "family",
  "disease",
  "pest",
  "symptom",
  "nutrient",
  "soil",
  "treatment",
  "environmental_requirement",
  "other"
]);
const evidenceRelationships = new Set([
  "describes",
  "associated_with",
  "symptom_of",
  "affects",
  "treatment_for",
  "requirement_of",
  "other"
]);
const evidenceKinds = new Set([
  "reference",
  "research_finding",
  "guidance",
  "hypothesis",
  "other"
]);
const rootVisibilityValues = new Set([
  "visible",
  "partially_visible",
  "not_visible",
  "unknown"
]);
const imageQualityValues = new Set(["clear", "partly_clear", "unclear"]);
const environmentalMeasurementTypes = new Set([
  "air_temperature",
  "relative_humidity",
  "light_intensity",
  "soil_moisture",
  "soil_ph",
  "water_ph",
  "water_conductivity",
  "other"
]);
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

router.use(authenticateToken);

function parseId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function getOwnedPlant(plantId, userId) {
  return db.prepare(`
    SELECT * FROM plants WHERE id = ? AND user_id = ?
  `).get(plantId, userId);
}

function parseOccurredAt(value) {
  if (value === undefined) return new Date().toISOString();
  if (typeof value !== "string" || value.length > 40) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp)
    ? new Date(timestamp).toISOString().replace("T", " ").replace("Z", "")
    : null;
}

function makeCursor(row) {
  return Buffer.from(JSON.stringify({
    occurredAt: row.occurred_at,
    sourceKind: row.source_kind,
    id: row.id
  })).toString("base64url");
}

function parseCursor(value) {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.length > 300) return false;

  try {
    const cursor = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (
      typeof cursor.occurredAt !== "string" ||
      !Number.isFinite(Date.parse(cursor.occurredAt)) ||
      !["memory", "care", "recommendation", "photo", "propagation", "soil"].includes(cursor.sourceKind) ||
      !Number.isSafeInteger(cursor.id) ||
      cursor.id < 1
    ) {
      return false;
    }
    return cursor;
  } catch {
    return false;
  }
}

function eventCategory(recordType, eventData = {}) {
  if (recordType === "health_assessment") return "health";
  if (recordType === "diagnosis") return "diagnoses";
  if (recordType === "treatment_recommendation" ||
      recordType === "treatment_performed" ||
      recordType === "treatment_outcome") return "treatments";
  if (recordType === "growth_milestone") return "growth";
  if (recordType === "propagation") return "growth";
  if (recordType === "soil_sample") return "soil";
  if (recordType === "observation" && eventData.observationContext === "root_zone") {
    return "root_zone";
  }
  if (recordType === "observation" && eventData.observationContext === "evidence_note") {
    return "evidence";
  }
  if (recordType === "observation" ||
      recordType === "environmental_observation") return "observations";
  return "care";
}

function getEventData(recordType, body) {
  const data = {};
  const details = body.details;

  if (details !== undefined) {
    if (typeof details !== "string" || details.trim().length > 2000) return null;
    if (details.trim()) data.details = details.trim();
  }

  if (recordType === "growth_milestone" && body.measurement !== undefined) {
    const { value, unit } = body.measurement || {};
    if (
      !Number.isFinite(value) ||
      value < 0 ||
      typeof unit !== "string" ||
      !unit.trim() ||
      unit.trim().length > 30
    ) return null;
    data.measurement = { value, unit: unit.trim() };
  }

  if (recordType === "growth_milestone" && body.reported_stage !== undefined) {
    if (!lifecycleStages.has(body.reported_stage)) return null;
    data.reportedStage = body.reported_stage;
  }

  if (
    ["observation", "environmental_observation"].includes(recordType) &&
    body.observation_context !== undefined
  ) {
    if (!observationContexts.has(body.observation_context)) return null;
    data.observationContext = body.observation_context;
  }

  if (recordType === "observation" && body.observation_context === "evidence_note") {
    const evidence = body.evidence;
    if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return null;

    const {
      subject_type: subjectType,
      subject_name: subjectName,
      relationship,
      evidence_kind: evidenceKind,
      source_title: sourceTitle,
      source_publisher: sourcePublisher,
      source_url: sourceUrl,
      source_version: sourceVersion,
      source_license: sourceLicense,
      source_region: sourceRegion,
      source_published_at: sourcePublishedAt,
      source_checked_at: sourceCheckedAt,
      limitations
    } = evidence;
    const textFields = [
      [subjectName, 160, true],
      [sourceTitle, 240, true],
      [sourcePublisher, 160, true],
      [sourceUrl, 2048, true],
      [sourceVersion, 120, false],
      [sourceLicense, 160, false],
      [sourceRegion, 160, false],
      [limitations, 1000, false]
    ];
    if (textFields.some(([value, maxLength, required]) =>
      required
        ? typeof value !== "string" || !value.trim() || value.trim().length > maxLength
        : value !== undefined && value !== null &&
          (typeof value !== "string" || value.trim().length > maxLength)
    )) return null;
    if (
      !evidenceSubjectTypes.has(subjectType) ||
      !evidenceRelationships.has(relationship) ||
      !evidenceKinds.has(evidenceKind)
    ) return null;

    let parsedSourceUrl;
    try {
      parsedSourceUrl = new URL(sourceUrl.trim());
    } catch {
      return null;
    }
    if (
      parsedSourceUrl.protocol !== "https:" ||
      parsedSourceUrl.username ||
      parsedSourceUrl.password
    ) return null;

    function validDateOnly(value) {
      if (value === undefined || value === null || value === "") return true;
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const date = new Date(`${value}T00:00:00.000Z`);
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
    }
    if (!validDateOnly(sourcePublishedAt) || !validDateOnly(sourceCheckedAt)) return null;

    data.evidence = {
      subjectType,
      subjectName: subjectName.trim(),
      relationship,
      evidenceKind,
      claim: body.summary.trim(),
      source: {
        title: sourceTitle.trim(),
        publisher: sourcePublisher.trim(),
        url: parsedSourceUrl.toString(),
        version: sourceVersion?.trim() || null,
        license: sourceLicense?.trim() || null,
        region: sourceRegion?.trim() || null,
        publishedAt: sourcePublishedAt || null,
        checkedAt: sourceCheckedAt || null
      },
      limitations: limitations?.trim() || null
    };
  } else if (body.evidence !== undefined) {
    return null;
  }

  if (recordType === "observation" && body.observation_context === "root_zone") {
    const rootZone = body.root_zone;
    if (
      !rootZone ||
      typeof rootZone !== "object" ||
      Array.isArray(rootZone) ||
      !rootVisibilityValues.has(rootZone.visibility)
    ) return null;

    const rootNotes = rootZone.root_notes;
    const drainageNotes = rootZone.drainage_notes;
    if (
      (rootNotes !== undefined &&
        (typeof rootNotes !== "string" || rootNotes.trim().length > 2000)) ||
      (drainageNotes !== undefined &&
        (typeof drainageNotes !== "string" || drainageNotes.trim().length > 500))
    ) return null;

    const dataForRootZone = { visibility: rootZone.visibility };
    if (rootNotes?.trim()) dataForRootZone.rootNotes = rootNotes.trim();
    if (drainageNotes?.trim()) dataForRootZone.drainageNotes = drainageNotes.trim();

    if (rootZone.container_dimensions !== undefined) {
      const { width, height, unit } = rootZone.container_dimensions || {};
      if (
        !Number.isFinite(width) || width <= 0 || width > 500 ||
        !Number.isFinite(height) || height <= 0 || height > 500 ||
        !["cm", "in"].includes(unit)
      ) return null;
      dataForRootZone.containerDimensions = { width, height, unit };
    }

    if (rootZone.image_quality !== undefined) {
      if (!imageQualityValues.has(rootZone.image_quality)) return null;
      dataForRootZone.imageQuality = rootZone.image_quality;
    }

    data.rootZone = dataForRootZone;
  } else if (body.root_zone !== undefined) {
    return null;
  }

  if (recordType === "environmental_observation" && body.measurement !== undefined) {
    const { value, unit, kind, type, method } = body.measurement || {};
    if (
      !Number.isFinite(value) ||
      typeof unit !== "string" ||
      !unit.trim() ||
      unit.trim().length > 30 ||
      !["measured", "estimated"].includes(kind) ||
      (type !== undefined && !environmentalMeasurementTypes.has(type)) ||
      (method !== undefined &&
        (typeof method !== "string" || method.trim().length > 120))
    ) return null;
    data.measurement = { value, unit: unit.trim(), kind };
    if (type !== undefined) data.measurement.type = type;
    if (method?.trim()) data.measurement.method = method.trim();
  }

  if (recordType === "treatment_outcome") {
    if (!["improved", "no_change", "worsened", "unclear"].includes(body.outcome)) {
      return null;
    }
    data.outcome = body.outcome;
  }

  return data;
}

function summarizeInsightEvidence(rows) {
  return rows.map(row => ({
    id: row.id,
    recordType: row.record_type,
    sourceType: row.source_type,
    summary: row.summary,
    occurredAt: row.occurred_at
  }));
}

function getPlantInsights(plant) {
  const records = db.prepare(`
    SELECT id, record_type, source_type, summary, event_data,
           related_event_id, occurred_at
    FROM plant_memory_events
    WHERE plant_id = ? AND user_id = ?
    ORDER BY occurred_at ASC, id ASC
  `).all(plant.id, plant.user_id).map(row => ({
    ...row,
    data: JSON.parse(row.event_data)
  }));
  const insights = [];

  const wateringAssessments = records.filter(record =>
    record.record_type === "health_assessment" &&
    record.source_type === "rule_based" &&
    (
      record.data.recommendations?.some(item => item.category === "watering") ||
      record.data.symptoms?.some(item => /water|wilting|root rot/i.test(item))
    )
  );
  if (wateringAssessments.length >= 2) {
    insights.push({
      id: "repeated-watering-concerns",
      plantId: plant.id,
      plantName: plant.name,
      title: "Repeated watering-related concerns",
      message: "Watering-related concerns appeared in multiple rule-based assessments. These are screening results, not diagnoses.",
      evidence: summarizeInsightEvidence(wateringAssessments.slice(-3))
    });
  }

  const improvedOutcomes = records.filter(record =>
    record.record_type === "treatment_outcome" &&
    record.data.outcome === "improved" &&
    record.related_event_id
  );
  for (const outcome of improvedOutcomes.slice(-2)) {
    const treatment = records.find(record => record.id === outcome.related_event_id);
    if (!treatment || treatment.record_type !== "treatment_performed") continue;
    insights.push({
      id: `reported-improvement-${outcome.id}`,
      plantId: plant.id,
      plantName: plant.name,
      title: "Improvement reported after treatment",
      message: "An improvement was recorded after this treatment. The sequence is user-reported and does not establish that the treatment caused the change.",
      evidence: summarizeInsightEvidence([treatment, outcome])
    });
  }

  const assessments = records.filter(record =>
    record.record_type === "health_assessment" &&
    typeof record.data.healthScore === "number"
  );
  if (assessments.length >= 2) {
    const first = assessments[0];
    const latest = assessments[assessments.length - 1];
    if (first.data.healthScore !== latest.data.healthScore) {
      insights.push({
        id: "health-assessment-change",
        plantId: plant.id,
        plantName: plant.name,
        title: "Recorded assessments changed",
        message: `Rule-based health scores changed from ${first.data.healthScore} to ${latest.data.healthScore}. This reflects recorded inputs, not a clinical diagnosis.`,
        evidence: summarizeInsightEvidence([first, latest])
      });
    }
  }

  const createdAt = Date.parse(`${plant.created_at}Z`);
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  if (Number.isFinite(createdAt) && createdAt <= cutoff) {
    const recentObservation = db.prepare(`
      SELECT id FROM plant_memory_events
      WHERE plant_id = ? AND user_id = ?
        AND record_type IN ('observation', 'growth_milestone')
        AND source_type = 'user_reported'
        AND occurred_at >= datetime('now', '-30 days')
      UNION ALL
      SELECT id FROM care_logs
      WHERE plant_id = ? AND user_id = ?
        AND action_type = 'observation'
        AND created_at >= datetime('now', '-30 days')
      LIMIT 1
    `).get(plant.id, plant.user_id, plant.id, plant.user_id);

    if (!recentObservation) {
      insights.push({
        id: "no-recent-observation",
        plantId: plant.id,
        plantName: plant.name,
        title: "No recent observation recorded",
        message: "No user-reported observation or growth note was recorded in the last 30 days.",
        evidence: []
      });
    }
  }

  return insights;
}

router.get("/insights", (req, res) => {
  const plants = db.prepare(`
    SELECT id, user_id, name, created_at FROM plants
    WHERE user_id = ? AND status = 'active'
    ORDER BY id
  `).all(req.user.id);
  const insights = plants.flatMap(getPlantInsights);
  res.json({ insights });
});

router.get("/plants/:plantId/profile", (req, res) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });

  const plant = getOwnedPlant(plantId, req.user.id);
  if (!plant) return res.status(404).json({ message: "Plant not found." });

  const counts = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM plant_memory_events
       WHERE plant_id = ? AND user_id = ?) AS memoryEvents,
      (SELECT COUNT(*) FROM care_logs
       WHERE plant_id = ? AND user_id = ?) AS careRecords,
      (SELECT COUNT(*) FROM plant_photos
       WHERE plant_id = ? AND user_id = ?) AS photos,
      (SELECT COUNT(*) FROM plant_propagation_records
       WHERE user_id = ? AND (parent_plant_id = ? OR child_plant_id = ?)) AS propagationRecords,
      (SELECT COUNT(*) FROM plant_soil_samples
       WHERE plant_id = ? AND user_id = ?) AS soilSamples
  `).get(
    plantId, req.user.id,
    plantId, req.user.id,
    plantId, req.user.id,
    req.user.id, plantId, plantId,
    plantId, req.user.id
  );
  const latestHealth = db.prepare(`
    SELECT id, source_type, summary, event_data, confidence, occurred_at
    FROM plant_memory_events
    WHERE plant_id = ? AND user_id = ? AND record_type = 'health_assessment'
    ORDER BY occurred_at DESC, id DESC LIMIT 1
  `).get(plantId, req.user.id);
  const latestDiagnosis = db.prepare(`
    SELECT id, source_type, summary, event_data, confidence, occurred_at
    FROM plant_memory_events
    WHERE plant_id = ? AND user_id = ? AND record_type = 'diagnosis'
    ORDER BY occurred_at DESC, id DESC LIMIT 1
  `).get(plantId, req.user.id);

  res.json({
    plant,
    counts,
    latestHealth: latestHealth
      ? { ...latestHealth, event_data: JSON.parse(latestHealth.event_data) }
      : null,
    latestDiagnosis: latestDiagnosis
      ? { ...latestDiagnosis, event_data: JSON.parse(latestDiagnosis.event_data) }
      : null,
    insights: getPlantInsights(plant)
  });
});

router.get("/plants/:plantId/events", (req, res) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });
  if (!getOwnedPlant(plantId, req.user.id)) {
    return res.status(404).json({ message: "Plant not found." });
  }

  const category = req.query.category || "all";
  if (!categories.includes(category)) {
    return res.status(400).json({ message: "Invalid timeline category." });
  }

  const searchParam = req.query.search;
  if (
    searchParam !== undefined &&
    (typeof searchParam !== "string" || searchParam.trim().length > 100)
  ) {
    return res.status(400).json({ message: "Search must be 100 characters or fewer." });
  }
  const search = searchParam?.trim() || "";

  const limit = req.query.limit === undefined ? PAGE_SIZE : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    return res.status(400).json({ message: `Limit must be between 1 and ${MAX_PAGE_SIZE}.` });
  }
  const cursor = parseCursor(req.query.cursor);
  if (cursor === false) return res.status(400).json({ message: "Invalid timeline cursor." });

  const rows = db.prepare(`
    WITH timeline AS (
      SELECT
        id, plant_id, user_id, record_type, source_type, summary, event_data,
        confidence, related_event_id, photo_id, occurred_at, created_at,
        CASE
          WHEN record_type = 'health_assessment' THEN 'health'
          WHEN record_type = 'diagnosis' THEN 'diagnoses'
          WHEN record_type IN ('treatment_recommendation', 'treatment_performed', 'treatment_outcome') THEN 'treatments'
          WHEN record_type = 'growth_milestone' THEN 'growth'
          WHEN record_type = 'observation'
            AND json_extract(event_data, '$.observationContext') = 'root_zone'
            THEN 'root_zone'
          WHEN record_type = 'observation'
            AND json_extract(event_data, '$.observationContext') = 'evidence_note'
            THEN 'evidence'
          WHEN record_type IN ('observation', 'environmental_observation') THEN 'observations'
          ELSE 'care'
        END AS category,
        'memory' AS source_kind
      FROM plant_memory_events
      UNION ALL
      SELECT
        record.id, record.child_plant_id AS plant_id, record.user_id,
        'propagation' AS record_type, 'user_reported' AS source_type,
        'Propagation recorded: ' || record.method AS summary,
        json_object(
          'method', record.method,
          'status', record.status,
          'startedAt', record.started_at,
          'outcomeAt', record.outcome_at,
          'notes', record.notes,
          'parentName', COALESCE(parent.name, record.parent_name_snapshot),
          'parentPlantId', record.parent_plant_id,
          'childPlantId', record.child_plant_id
        ) AS event_data,
        NULL AS confidence, NULL AS related_event_id, NULL AS photo_id,
        record.started_at AS occurred_at, record.created_at,
        'growth' AS category, 'propagation' AS source_kind
      FROM plant_propagation_records AS record
      LEFT JOIN plants AS parent
        ON parent.id = record.parent_plant_id AND parent.user_id = record.user_id
      UNION ALL
      SELECT
        id, plant_id, user_id, 'soil_sample' AS record_type,
        source_type,
        'Soil sample recorded: ' || COALESCE(
          NULLIF(medium, ''), NULLIF(texture, ''), NULLIF(drainage, ''), 'details saved'
        ) AS summary,
        json_object(
          'sampledAt', sampled_at,
          'medium', medium,
          'texture', texture,
          'drainage', drainage,
          'phValue', ph_value,
          'phBasis', ph_basis,
          'phMethod', ph_method,
          'notes', notes
        ) AS event_data,
        NULL AS confidence, NULL AS related_event_id, NULL AS photo_id,
        sampled_at AS occurred_at, created_at,
        'soil' AS category, 'soil' AS source_kind
      FROM plant_soil_samples
      UNION ALL
      SELECT
        id, plant_id, user_id, 'care' AS record_type, 'user_reported' AS source_type,
        COALESCE(NULLIF(observation, ''), NULLIF(notes, ''), action_type) AS summary,
        json_object('action_type', action_type, 'observation', observation, 'notes', notes) AS event_data,
        NULL AS confidence, NULL AS related_event_id, NULL AS photo_id,
        created_at AS occurred_at, created_at,
        'care' AS category, 'care' AS source_kind
      FROM care_logs
      UNION ALL
      SELECT
        id, plant_id, user_id, 'care_recommendation' AS record_type, 'rule_based' AS source_type,
        recommendation AS summary,
        json_object('category', category, 'legacy', 1) AS event_data,
        NULL AS confidence, NULL AS related_event_id, NULL AS photo_id,
        created_at AS occurred_at, created_at,
        'treatments' AS category, 'recommendation' AS source_kind
      FROM ai_recommendations
      UNION ALL
      SELECT
        id, plant_id, user_id, 'photo' AS record_type, 'user_reported' AS source_type,
        'Plant photo saved' AS summary,
        json_object('mime_type', mime_type, 'size_bytes', size_bytes) AS event_data,
        NULL AS confidence, NULL AS related_event_id, id AS photo_id,
        created_at AS occurred_at, created_at,
        'photos' AS category, 'photo' AS source_kind
      FROM plant_photos
    )
    SELECT * FROM timeline
    WHERE plant_id = ? AND user_id = ?
      AND (? = 'all' OR category = ?)
      AND (
        ? = '' OR
        instr(lower(summary), lower(?)) > 0 OR
        instr(lower(event_data), lower(?)) > 0
      )
      AND (
        ? IS NULL OR occurred_at < ? OR (
          occurred_at = ? AND (
            source_kind > ? OR (source_kind = ? AND id < ?)
          )
        )
      )
    ORDER BY occurred_at DESC, source_kind ASC, id DESC
    LIMIT ?
  `).all(
    plantId,
    req.user.id,
    category,
    category,
    search,
    search,
    search,
    cursor ? cursor.occurredAt : null,
    cursor?.occurredAt || null,
    cursor?.occurredAt || null,
    cursor?.sourceKind || null,
    cursor?.sourceKind || null,
    cursor?.id || null,
    limit + 1
  );

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit).map(row => ({
    ...row,
    event_data: JSON.parse(row.event_data)
  }));
  res.json({
    events: page,
    nextCursor: hasMore ? makeCursor(page[page.length - 1]) : null,
    hasMore
  });
});

router.post("/plants/:plantId/events", (req, res) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });
  if (!getOwnedPlant(plantId, req.user.id)) {
    return res.status(404).json({ message: "Plant not found." });
  }

  const body = req.body || {};
  const { record_type: recordType, summary, related_event_id: relatedEventId } = body;
  if (!userRecordTypes.has(recordType)) {
    return res.status(400).json({ message: "This memory record type cannot be submitted by a user." });
  }
  if (recordType === "observation" && body.observation_context === "root_zone") {
    return res.status(400).json({
      message: "Use the root-zone observation endpoint for root-zone records."
    });
  }
  if (typeof summary !== "string" || !summary.trim() || summary.trim().length > 500) {
    return res.status(400).json({ message: "Summary is required and must be 500 characters or fewer." });
  }

  const occurredAt = parseOccurredAt(body.occurred_at);
  if (!occurredAt) return res.status(400).json({ message: "Invalid event timestamp." });
  const eventData = getEventData(recordType, body);
  if (!eventData) return res.status(400).json({ message: "Invalid details for this memory record." });

  let relatedId = null;
  if (recordType === "treatment_outcome") {
    relatedId = parseId(relatedEventId);
    if (!relatedId) {
      return res.status(400).json({ message: "Treatment outcomes must reference a performed treatment." });
    }
    const related = db.prepare(`
      SELECT id FROM plant_memory_events
      WHERE id = ? AND plant_id = ? AND user_id = ?
        AND record_type = 'treatment_performed'
    `).get(relatedId, plantId, req.user.id);
    if (!related) return res.status(400).json({ message: "Related treatment was not found." });
  } else if (relatedEventId !== undefined && relatedEventId !== null) {
    relatedId = parseId(relatedEventId);
    if (!relatedId) return res.status(400).json({ message: "Invalid related event ID." });
    const related = db.prepare(`
      SELECT id FROM plant_memory_events
      WHERE id = ? AND plant_id = ? AND user_id = ?
    `).get(relatedId, plantId, req.user.id);
    if (!related) return res.status(400).json({ message: "Related memory record was not found." });
  }

  const id = saveEvent(db, {
    plantId,
    userId: req.user.id,
    recordType,
    sourceType: "user_reported",
    summary: summary.trim(),
    eventData,
    relatedEventId: relatedId,
    occurredAt
  });
  const event = db.prepare(`
    SELECT id, plant_id, record_type, source_type, summary, event_data,
           confidence, related_event_id, occurred_at, created_at
    FROM plant_memory_events WHERE id = ? AND user_id = ?
  `).get(id, req.user.id);

  res.status(201).json({
    event: { ...event, event_data: JSON.parse(event.event_data) }
  });
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(req, file, callback) {
    if (!allowedImageTypes.has(file.mimetype)) {
      return callback(new Error("Only JPG, PNG and WEBP images are allowed."));
    }
    callback(null, true);
  }
});

function validImageSignature(file) {
  const { buffer, mimetype } = file;
  if (mimetype === "image/jpeg") {
    return buffer.length >= 3 &&
      buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimetype === "image/png") {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a
    ]));
  }
  return mimetype === "image/webp" &&
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP";
}

router.post("/plants/:plantId/root-zone-observations", (req, res, next) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });
  if (!getOwnedPlant(plantId, req.user.id)) {
    return res.status(404).json({ message: "Plant not found." });
  }
  next();
}, (req, res, next) => {
  upload.single("image")(req, res, error => {
    if (error) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({
        message: status === 413 ? "Image must be 5 MB or smaller." : error.message
      });
    }
    next();
  });
}, (req, res) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });
  if (!getOwnedPlant(plantId, req.user.id)) {
    return res.status(404).json({ message: "Plant not found." });
  }

  const body = req.body || {};
  if (typeof body.summary !== "string" || !body.summary.trim() || body.summary.trim().length > 500) {
    return res.status(400).json({ message: "Summary is required and must be 500 characters or fewer." });
  }
  const occurredAt = parseOccurredAt(body.occurred_at);
  if (!occurredAt) return res.status(400).json({ message: "Invalid event timestamp." });
  if (body.image_quality && !req.file) {
    return res.status(400).json({ message: "Image quality notes require an attached image." });
  }
  if (req.file && !validImageSignature(req.file)) {
    return res.status(400).json({
      message: "The uploaded file does not match a supported image format."
    });
  }

  const rootZone = {
    visibility: body.root_visibility,
    root_notes: body.root_notes,
    drainage_notes: body.drainage_notes
  };
  const hasWidth = body.container_width !== undefined && body.container_width !== "";
  const hasHeight = body.container_height !== undefined && body.container_height !== "";
  const hasUnit = body.container_unit !== undefined && body.container_unit !== "";
  if (hasWidth || hasHeight || hasUnit) {
    rootZone.container_dimensions = {
      width: hasWidth ? Number(body.container_width) : null,
      height: hasHeight ? Number(body.container_height) : null,
      unit: body.container_unit
    };
  }
  if (body.image_quality) rootZone.image_quality = body.image_quality;

  const eventData = getEventData("observation", {
    observation_context: "root_zone",
    root_zone: rootZone
  });
  if (!eventData) {
    return res.status(400).json({ message: "Invalid root-zone observation details." });
  }

  const eventInput = {
    plantId,
    userId: req.user.id,
    recordType: "observation",
    sourceType: "user_reported",
    summary: body.summary.trim(),
    eventData,
    occurredAt
  };
  let eventId;
  let photoId = null;
  if (req.file) {
    const saved = savePhotoAndEvent(db, {
      plantId,
      userId: req.user.id,
      mimeType: req.file.mimetype,
      imageData: req.file.buffer,
      photoSource: "user_upload"
    }, eventInput);
    eventId = saved.eventId;
    photoId = saved.photoId;
  } else {
    eventId = saveEvent(db, eventInput);
  }

  const event = db.prepare(`
    SELECT id, plant_id, record_type, source_type, summary, event_data,
           confidence, related_event_id, photo_id, occurred_at, created_at
    FROM plant_memory_events WHERE id = ? AND user_id = ?
  `).get(eventId, req.user.id);
  const photo = photoId ? db.prepare(`
    SELECT id, plant_id, mime_type, size_bytes, photo_source, created_at
    FROM plant_photos WHERE id = ? AND user_id = ?
  `).get(photoId, req.user.id) : null;

  res.status(201).json({
    event: { ...event, event_data: JSON.parse(event.event_data) },
    photo
  });
});

router.get("/plants/:plantId/photos", (req, res) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });
  if (!getOwnedPlant(plantId, req.user.id)) {
    return res.status(404).json({ message: "Plant not found." });
  }
  const photos = db.prepare(`
    SELECT id, plant_id, mime_type, size_bytes, photo_source, created_at
    FROM plant_photos
    WHERE plant_id = ? AND user_id = ?
    ORDER BY created_at DESC, id DESC
  `).all(plantId, req.user.id);
  res.json({ photos });
});

router.post("/plants/:plantId/photos", (req, res, next) => {
  upload.single("image")(req, res, error => {
    if (error) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({
        message: status === 413 ? "Image must be 5 MB or smaller." : error.message
      });
    }
    next();
  });
}, (req, res) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });
  if (!getOwnedPlant(plantId, req.user.id)) {
    return res.status(404).json({ message: "Plant not found." });
  }
  if (!req.file) return res.status(400).json({ message: "Please upload a plant image." });
  if (!validImageSignature(req.file)) {
    return res.status(400).json({
      message: "The uploaded file does not match a supported image format."
    });
  }

  const id = savePhoto(db, {
    plantId,
    userId: req.user.id,
    mimeType: req.file.mimetype,
    imageData: req.file.buffer,
    photoSource: "user_upload"
  });
  const photo = db.prepare(`
    SELECT id, plant_id, mime_type, size_bytes, photo_source, created_at
    FROM plant_photos WHERE id = ? AND user_id = ?
  `).get(id, req.user.id);
  res.status(201).json({ photo });
});

router.get("/plants/:plantId/photos/:photoId/content", (req, res) => {
  const plantId = parseId(req.params.plantId);
  const photoId = parseId(req.params.photoId);
  if (!plantId || !photoId) {
    return res.status(400).json({ message: "Invalid plant or photo ID." });
  }
  const photo = db.prepare(`
    SELECT mime_type, image_data FROM plant_photos
    WHERE id = ? AND plant_id = ? AND user_id = ?
  `).get(photoId, plantId, req.user.id);
  if (!photo) return res.status(404).json({ message: "Plant photo not found." });

  res.set({
    "Cache-Control": "private, no-store",
    "Content-Type": photo.mime_type,
    "Content-Length": photo.image_data.length,
    "Content-Disposition": "inline; filename=\"plant-photo\"",
    "X-Content-Type-Options": "nosniff"
  });
  res.send(photo.image_data);
});

module.exports = router;
