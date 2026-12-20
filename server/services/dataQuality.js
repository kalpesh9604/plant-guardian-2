const STALE_OBSERVATION_DAYS = 90;

function parseDatabaseTimestamp(value) {
  if (typeof value !== "string") return NaN;
  const normalized = value.includes("T")
    ? value
    : `${value.replace(" ", "T")}Z`;
  return Date.parse(normalized);
}

function addDuplicateFindings(findings, plant, records) {
  const groups = new Map();
  for (const record of records) {
    const identity = [
      record.recordType,
      record.summary,
      record.occurredAt
    ].join("\u0000");
    const matches = groups.get(identity) || [];
    matches.push(record);
    groups.set(identity, matches);
  }

  for (const matches of groups.values()) {
    if (matches.length < 2) continue;
    findings.push({
      code: "possible_duplicate_records",
      severity: "info",
      plantId: plant.id,
      plantName: plant.name,
      title: "Identical owner-reported records share the same timestamp",
      evidence: {
        recordType: matches[0].recordType,
        summary: matches[0].summary,
        occurredAt: matches[0].occurredAt,
        recordIds: matches.map(record => record.id)
      },
      suggestion: "Review these records; they are only possible duplicates and have not been changed."
    });
  }
}

function addMeasurementConsistencyFindings(findings, plant, records) {
  const groups = new Map();
  for (const record of records) {
    const measurement = record.measurement;
    if (
      !measurement ||
      typeof measurement.value !== "number" ||
      !Number.isFinite(measurement.value) ||
      typeof measurement.unit !== "string"
    ) continue;

    const identity = [
      record.recordType,
      record.occurredAt,
      measurement.unit.trim().toLowerCase()
    ].join("\u0000");
    const matches = groups.get(identity) || [];
    matches.push({ ...record, measurement });
    groups.set(identity, matches);
  }

  for (const matches of groups.values()) {
    const distinctValues = [...new Set(matches.map(record => record.measurement.value))];
    if (matches.length < 2 || distinctValues.length < 2) continue;
    findings.push({
      code: "measurements_need_review",
      severity: "info",
      plantId: plant.id,
      plantName: plant.name,
      title: "Measurements recorded at the same time differ",
      evidence: {
        recordType: matches[0].recordType,
        occurredAt: matches[0].occurredAt,
        unit: matches[0].measurement.unit,
        records: matches.map(record => ({
          recordId: record.id,
          value: record.measurement.value
        }))
      },
      suggestion: "Confirm the values and units in the original records; the difference may have a valid explanation."
    });
  }

  const unitGroups = new Map();
  for (const record of records) {
    const measurement = record.measurement;
    if (!measurement || typeof measurement.unit !== "string") continue;
    const identity = [
      record.recordType,
      record.summary.trim().toLowerCase()
    ].join("\u0000");
    const matches = unitGroups.get(identity) || [];
    matches.push(record);
    unitGroups.set(identity, matches);
  }
  for (const matches of unitGroups.values()) {
    const units = [...new Set(matches.map(record => record.measurement.unit.trim()).filter(Boolean))];
    if (units.length < 2) continue;
    findings.push({
      code: "inconsistent_measurement_units",
      severity: "info",
      plantId: plant.id,
      plantName: plant.name,
      title: "Similar measurement records use different unit labels",
      evidence: {
        recordType: matches[0].recordType,
        summary: matches[0].summary,
        units,
        recordIds: matches.map(record => record.id)
      },
      suggestion: "Confirm the measurement type and units before comparing values; no conversion was attempted."
    });
  }
}

function getDataQualityReport(db, userId) {
  const plants = db.prepare(`
    SELECT id, name, species, created_at, watering_interval_days
    FROM plants
    WHERE user_id = ?
    ORDER BY id
  `).all(userId);
  const plantsById = new Map(plants.map(plant => [plant.id, plant]));
  const findings = [];
  const now = Date.now();
  const duplicatePlants = new Map();

  for (const plant of plants) {
    const plantIdentity = `${plant.name.trim().toLowerCase()}\u0000${(plant.species || "").trim().toLowerCase()}`;
    const matchingPlants = duplicatePlants.get(plantIdentity) || [];
    matchingPlants.push(plant);
    duplicatePlants.set(plantIdentity, matchingPlants);

    if (
      !Number.isInteger(plant.watering_interval_days) ||
      plant.watering_interval_days < 1 ||
      plant.watering_interval_days > 365
    ) {
      findings.push({
        code: "invalid_care_interval",
        severity: "info",
        plantId: plant.id,
        plantName: plant.name,
        title: "The saved watering interval is outside the supported range",
        evidence: {
          field: "watering_interval_days",
          recordedValue: plant.watering_interval_days,
          supportedRangeDays: [1, 365]
        },
        suggestion: "Review the profile value. This check does not determine the plant's actual watering needs."
      });
    }

    if (!plant.species || !plant.species.trim()) {
      findings.push({
        code: "missing_species",
        severity: "info",
        plantId: plant.id,
        plantName: plant.name,
        title: "Species is not recorded",
        evidence: { field: "species", recordedValue: plant.species },
        suggestion: "Add a species only if you know it; otherwise leave it unknown."
      });
    }

    const observationRecords = db.prepare(`
      SELECT id, occurred_at
      FROM plant_memory_events
      WHERE plant_id = ? AND user_id = ?
        AND source_type = 'user_reported'
        AND record_type IN ('observation', 'growth_milestone', 'environmental_observation')
      ORDER BY occurred_at DESC, id DESC
    `).all(plant.id, userId);
    if (!observationRecords.length) {
      findings.push({
        code: "no_observation_recorded",
        severity: "info",
        plantId: plant.id,
        plantName: plant.name,
        title: "No plant observation is recorded",
        evidence: { recordType: "observation", matchingRecords: 0 },
        suggestion: "Record an observation if you have one; this finding does not imply a plant problem."
      });
    } else {
      const lastObservationAt = parseDatabaseTimestamp(observationRecords[0].occurred_at);
      if (
        Number.isFinite(lastObservationAt) &&
        now - lastObservationAt > STALE_OBSERVATION_DAYS * 24 * 60 * 60 * 1000
      ) {
        findings.push({
          code: "stale_observation",
          severity: "info",
          plantId: plant.id,
          plantName: plant.name,
          title: "The latest user-reported observation is older than 90 days",
          evidence: {
            recordType: "user_reported observation, growth, or environmental record",
            lastRecordedAt: observationRecords[0].occurred_at,
            ageDays: Math.floor((now - lastObservationAt) / (24 * 60 * 60 * 1000))
          },
          suggestion: "Record a new observation if you have current information; older history remains unchanged."
        });
      }
    }

    const measurements = db.prepare(`
      SELECT id, record_type, summary, occurred_at, event_data
      FROM plant_memory_events
      WHERE plant_id = ? AND user_id = ?
        AND record_type IN ('growth_milestone', 'environmental_observation')
    `).all(plant.id, userId);
    const parsedMeasurements = [];
    for (const record of measurements) {
      const eventData = JSON.parse(record.event_data);
      const measurement = eventData.measurement;
      if (!measurement) continue;
      if (record.record_type === "growth_milestone" && measurement.value < 0) {
        findings.push({
          code: "impossible_growth_measurement",
          severity: "info",
          plantId: plant.id,
          plantName: plant.name,
          recordId: record.id,
          title: "A growth measurement is negative",
          evidence: {
            recordId: record.id,
            recordType: record.record_type,
            measurement
          },
          suggestion: "Review the signed value and its unit in the original record; no data was changed."
        });
        continue;
      }
      if (
        typeof measurement.value === "number" &&
        Number.isFinite(measurement.value) &&
        typeof measurement.unit === "string" &&
        measurement.unit.trim()
      ) {
        parsedMeasurements.push({
          id: record.id,
          recordType: record.record_type,
          summary: record.summary,
          occurredAt: record.occurred_at,
          measurement
        });
        continue;
      }

      findings.push({
        code: "incomplete_measurement_metadata",
        severity: "info",
        plantId: plant.id,
        plantName: plant.name,
        recordId: record.id,
        title: "A recorded measurement lacks a usable value or unit",
        evidence: {
          recordId: record.id,
          recordType: record.record_type,
          measurement
        },
        suggestion: "Review the original record and add a real value and unit if known."
      });
    }

    addMeasurementConsistencyFindings(findings, plant, parsedMeasurements);

    const ownerReportedEvents = db.prepare(`
      SELECT id, record_type, summary, occurred_at
      FROM plant_memory_events
      WHERE plant_id = ? AND user_id = ? AND source_type = 'user_reported'
    `).all(plant.id, userId).map(record => ({
      id: record.id,
      recordType: record.record_type,
      summary: record.summary,
      occurredAt: record.occurred_at
    }));
    const careRecords = db.prepare(`
      SELECT id, action_type, observation, notes, created_at
      FROM care_logs
      WHERE plant_id = ? AND user_id = ?
    `).all(plant.id, userId).map(record => ({
      id: record.id,
      recordType: `care:${record.action_type}`,
      summary: JSON.stringify([
        record.action_type,
        record.observation || "",
        record.notes || ""
      ]),
      occurredAt: record.created_at
    }));
    ownerReportedEvents.push(...careRecords);
    addDuplicateFindings(findings, plant, ownerReportedEvents);
  }

  for (const matches of duplicatePlants.values()) {
    if (matches.length < 2) continue;
    findings.push({
      code: "possible_duplicate_plants",
      severity: "info",
      plantId: matches[0].id,
      plantName: matches[0].name,
      title: "Plants have the same saved name and species",
      evidence: {
        plantIds: matches.map(plant => plant.id),
        name: matches[0].name,
        species: matches[0].species
      },
      suggestion: "Review these profiles; same-name plants can be intentional and none were merged."
    });
  }

  const assessmentsWithoutLineage = db.prepare(`
    SELECT event.id, event.plant_id, event.record_type, event.source_type
    FROM plant_memory_events AS event
    WHERE event.user_id = ?
      AND event.source_type IN ('ai_generated', 'rule_based')
      AND NOT EXISTS (
        SELECT 1
        FROM analysis_lineage AS lineage
        WHERE lineage.output_event_id = event.id
          AND lineage.plant_id = event.plant_id
          AND lineage.user_id = event.user_id
      )
    ORDER BY event.id
  `).all(userId);
  for (const event of assessmentsWithoutLineage) {
    const plant = plantsById.get(event.plant_id);
    findings.push({
      code: "missing_analysis_lineage",
      severity: "info",
      plantId: event.plant_id,
      plantName: plant?.name,
      recordId: event.id,
      title: "A generated assessment has no linked provenance record",
      evidence: {
        recordType: event.record_type,
        sourceType: event.source_type,
        recordId: event.id
      },
      suggestion: "Review this older assessment's available context. The missing lineage was not reconstructed or inferred."
    });
  }

  const brokenRelationships = [
    ["care_logs", "plant_id"],
    ["reminders", "plant_id"],
    ["ai_recommendations", "plant_id"]
  ].map(([table, plantColumn]) => {
    const count = db.prepare(`
      SELECT COUNT(*) AS count
      FROM ${table} AS record
      LEFT JOIN plants AS plant
        ON plant.id = record.${plantColumn}
       AND plant.user_id = record.user_id
      WHERE record.user_id = ? AND plant.id IS NULL
    `).get(userId).count;
    return { table, count };
  }).filter(item => item.count > 0);
  const brokenPlantContexts = db.prepare(`
    SELECT COUNT(*) AS count
    FROM ai_chat_sessions AS session
    LEFT JOIN plants AS plant
      ON plant.id = session.plant_id AND plant.user_id = session.user_id
    WHERE session.user_id = ?
      AND session.plant_id IS NOT NULL
      AND plant.id IS NULL
  `).get(userId).count;
  if (brokenRelationships.length || brokenPlantContexts) {
    findings.push({
      code: "broken_relationships",
      severity: "info",
      title: "Some saved records reference a plant outside their owner scope",
      evidence: {
        affectedRecordCounts: brokenRelationships,
        chatSessions: brokenPlantContexts
      },
      suggestion: "Contact support to review these legacy references; no foreign-account details are exposed and nothing was changed."
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    scope: "Owner-provided records only. Findings are conservative review prompts, not diagnoses or corrections. Identical records, similar labels, and same-time measurement differences may have valid explanations.",
    plantsChecked: plants.length,
    staleObservationThresholdDays: STALE_OBSERVATION_DAYS,
    findings
  };
}

module.exports = {
  STALE_OBSERVATION_DAYS,
  getDataQualityReport
};
