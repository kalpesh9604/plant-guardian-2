// Read models derived from existing records. No state is written back to plant memory.
const HISTORY_LIMIT = 300;
const RULE_VERSION = "recorded-state-v1";

function loadHistory(db, plantId, userId) {
  const rows = db.prepare(`
    SELECT * FROM (SELECT id, 'memory' AS kind, record_type AS type, source_type AS source,
      summary, event_data AS data, occurred_at AS at, related_event_id AS relatedId
    FROM plant_memory_events WHERE plant_id = ? AND user_id = ?
    UNION ALL
    SELECT id, 'care', action_type, 'user_reported', action_type,
      json_object('observation', observation, 'notes', notes), created_at, NULL
    FROM care_logs WHERE plant_id = ? AND user_id = ?
    UNION ALL
    SELECT id, 'soil', 'soil_sample', source_type, 'Soil sample',
      json_object('phValue', ph_value, 'phBasis', ph_basis, 'medium', medium), sampled_at, NULL
    FROM plant_soil_samples WHERE plant_id = ? AND user_id = ?) history
    ORDER BY julianday(at) DESC, kind ASC, id DESC LIMIT ?
  `).all(plantId, userId, plantId, userId, plantId, userId, HISTORY_LIMIT + 1);
  return {
    truncated: rows.length > HISTORY_LIMIT,
    records: rows.slice(0, HISTORY_LIMIT).reverse().map(row => ({ ...row, data: JSON.parse(row.data) }))
  };
}

function reference(row) {
  return { id: row.id, kind: row.kind, type: row.type, source: row.source, at: row.at, summary: row.summary };
}

function deriveState(records) {
  const fields = {};
  const put = (key, value, row, basis = row.source) => {
    if (value !== null && value !== undefined && value !== "") fields[key] = { value, basis, evidence: reference(row) };
  };
  for (const row of records) {
    const d = row.data;
    if (row.type === "diagnosis" && row.source === "ai_generated") {
      put("photoAssessment", d.analysis?.condition || row.summary, row, "ai_generated");
    } else if (row.type === "health_assessment") {
      put("careAssessment", d.healthStatus || row.summary, row, row.source);
    } else if (row.type === "growth_milestone") {
      put("growthStage", d.reportedStage || row.summary, row);
      if (d.measurement) put("growthMeasurement", d.measurement, row);
    } else if (row.type === "environmental_observation" && d.measurement?.type) {
      put(`environment:${d.measurement.type}`, d.measurement, row, `${row.source}:${d.measurement.kind}`);
    } else if (row.type === "soil_sample") {
      if (d.phValue != null) put("soilPh", { value: d.phValue, unit: "pH", kind: d.phBasis }, row);
      if (d.medium) put("soilMedium", d.medium, row);
    } else if (row.kind === "care") {
      put(`care:${row.type}`, row.at, row);
    } else if (row.type === "observation" && !d.evidence && !d.graphLink && !d.adaptiveLink && !d.visualComparison && !d.onboardingProfile && !d.placementReview) {
      put("latestObservation", row.summary, row);
    } else if (row.type === "treatment_outcome") {
      put("reportedOutcome", d.outcome, row);
    }
  }
  return fields;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function detectAnomalies(records) {
  const flags = [];
  const symptoms = new Map();
  const series = new Map();
  for (const row of records) {
    const list = row.data.userReportedSymptoms || row.data.symptoms;
    if (Array.isArray(list) && ["diagnosis", "health_assessment"].includes(row.type)) {
      for (const sign of new Set(list.filter(x => typeof x === "string").map(x => x.trim().toLowerCase()).filter(Boolean))) {
        const dates = symptoms.get(sign) || new Map();
        dates.set(row.at.slice(0, 10), row);
        symptoms.set(sign, dates);
      }
    }
    const m = row.data.measurement;
    if (row.type === "environmental_observation" && m?.type && m?.unit && Number.isFinite(m.value)) {
      const key = JSON.stringify([m.type, m.unit, m.kind, m.method || null]);
      const values = series.get(key) || [];
      values.push({ value: m.value, row });
      series.set(key, values);
    }
  }
  for (const [sign, dates] of symptoms) {
    if (dates.size >= 3) flags.push({
      type: "recurring_symptom", priority: "review", title: `Recurring report · ${sign}`,
      reason: `Reported on ${dates.size} distinct dates in the available history. This does not establish a disease.`,
      evidence: [...dates.values()].slice(-5).map(reference)
    });
  }
  for (const [key, values] of series) {
    if (values.length < 4) continue;
    const latest = values[values.length - 1];
    const prior = values.slice(-11, -1);
    const center = median(prior.map(x => x.value));
    const deviation = median(prior.map(x => Math.abs(x.value - center)));
    const threshold = Math.max(3 * deviation, Math.abs(center) * 0.1, 1e-9);
    if (Math.abs(latest.value - center) > threshold) {
      const [type, unit, kind] = JSON.parse(key);
      flags.push({
        type: "measurement_change", priority: "review", title: `Unusual recorded ${type.replaceAll("_", " ")}`,
        reason: `Latest ${latest.value} ${unit} (${kind}) differs from the prior median ${center} ${unit}. Flag uses a heuristic threshold and does not establish plant stress.`,
        evidence: [...prior.map(x => x.row), latest.row].map(reference)
      });
    }
  }
  return flags;
}

function buildPlantIntelligence(db, plant) {
  const { records, truncated } = loadHistory(db, plant.id, plant.user_id);
  const current = deriveState(records);
  const previous = deriveState(records.slice(0, -1));
  const changes = Object.keys(current).filter(key =>
    JSON.stringify(current[key].value) !== JSON.stringify(previous[key]?.value)
  ).map(key => ({ key, previous: previous[key] || null, current: current[key] }));
  const expected = ["photoAssessment", "growthStage", "environment:air_temperature",
    "environment:relative_humidity", "environment:light_intensity", "soilPh"];
  return {
    plant: { id: plant.id, name: plant.name, species: plant.species },
    ruleVersion: RULE_VERSION, current, previous, changes,
    latestRecord: records.length ? reference(records[records.length - 1]) : null,
    missing: expected.filter(key => !current[key]), anomalies: detectAnomalies(records),
    history: { records: records.length, truncated, limit: HISTORY_LIMIT },
    limitations: ["State reflects the latest available records, which may be old.",
      "AI assessments are estimates. Missing fields are unknown.",
      "Flags are review prompts based on recorded data, not diagnoses."]
  };
}

module.exports = { loadHistory, deriveState, detectAnomalies, buildPlantIntelligence, reference };
