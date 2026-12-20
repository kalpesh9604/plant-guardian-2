function readFollowUp(db, raw, plantId, userId) {
  if (raw === undefined) return null;
  let input;
  try {
    input = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    throw new Error("Invalid follow-up details.");
  }
  const validId = value => Number.isSafeInteger(value) && value > 0;
  if (!input || !validId(input.assessmentId) || typeof input.occurredAt !== "string" ||
      input.occurredAt.length > 40 || !Number.isFinite(Date.parse(input.occurredAt)) ||
      typeof input.changes !== "string" || !input.changes.trim() || input.changes.length > 2000 ||
      !["improved", "unchanged", "worsened", "unknown"].includes(input.outcome) ||
      (input.treatmentId != null && !validId(input.treatmentId))) {
    throw new Error("Invalid follow-up details.");
  }
  const baseline = db.prepare(`SELECT id, summary, occurred_at, photo_id, event_data FROM plant_memory_events
    WHERE id = ? AND plant_id = ? AND user_id = ?
      AND record_type = 'diagnosis' AND source_type = 'ai_generated'`
  ).get(input.assessmentId, plantId, userId);
  const time = Date.parse(input.occurredAt);
  const eventTime = value => Date.parse(value.replace(" ", "T") + (value.includes("Z") ? "" : "Z"));
  if (!baseline || !Number.isFinite(eventTime(baseline.occurred_at)) || time <= eventTime(baseline.occurred_at)) {
    throw new Error("Select an earlier AI assessment for this plant.");
  }
  let treatment = null;
  if (input.treatmentId != null) {
    treatment = db.prepare(`SELECT id, summary, occurred_at FROM plant_memory_events
      WHERE id = ? AND plant_id = ? AND user_id = ? AND record_type = 'treatment_performed'`
    ).get(input.treatmentId, plantId, userId);
    if (!treatment || !Number.isFinite(eventTime(treatment.occurred_at)) || eventTime(treatment.occurred_at) > time) {
      throw new Error("Select a treatment for this plant dated on or before the follow-up.");
    }
  }
  return {
    assessmentId: baseline.id,
    baselineSummary: baseline.summary,
    baselineOccurredAt: baseline.occurred_at,
    baselinePhotoId: baseline.photo_id,
    baselineAnalysis: JSON.parse(baseline.event_data).analysis || null,
    occurredAt: new Date(time).toISOString().replace("T", " ").replace("Z", ""),
    changes: input.changes.trim(),
    outcome: input.outcome,
    treatmentId: input.treatmentId ?? null,
    treatment: treatment || null
  };
}

module.exports = { readFollowUp };
