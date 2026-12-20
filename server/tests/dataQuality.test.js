const test = require("node:test");
const assert = require("node:assert/strict");

process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-only-secret-that-is-at-least-thirty-two-bytes";

const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../database/db");
require("../database/schema");

const userId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Quality owner', 'quality-owner@example.test', 'test-hash')
`).run().lastInsertRowid;
const plantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Unknown fern')
`).run(userId).lastInsertRowid;
const duplicatePlantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Unknown fern')
`).run(userId).lastInsertRowid;
const observedPlantId = db.prepare(`
  INSERT INTO plants (user_id, name, species) VALUES (?, 'Observed fern', 'Boston fern')
`).run(userId).lastInsertRowid;
const noObservationPlantId = db.prepare(`
  INSERT INTO plants (user_id, name, species, watering_interval_days)
  VALUES (?, 'No observation plant', 'Unknown', 0)
`).run(userId).lastInsertRowid;
const otherUserId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Quality other', 'quality-other@example.test', 'test-hash')
`).run().lastInsertRowid;
const otherPlantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Private plant')
`).run(otherUserId).lastInsertRowid;
db.prepare(`
  INSERT INTO care_logs (plant_id, user_id, action_type, observation)
  VALUES (?, ?, 'watering', 'Legacy ownership mismatch')
`).run(otherPlantId, userId);
const measurementEventId = db.prepare(`
  INSERT INTO plant_memory_events (
    plant_id, user_id, record_type, source_type, summary, event_data, occurred_at
  ) VALUES (?, ?, 'environmental_observation', 'user_reported', 'Room temperature note',
            '{"measurement":{"value":23}}', '2026-01-01 11:00:00')
`).run(plantId, userId).lastInsertRowid;
for (const value of [23, 24]) {
  db.prepare(`
    INSERT INTO plant_memory_events (
      plant_id, user_id, record_type, source_type, summary, event_data, occurred_at
    ) VALUES (?, ?, 'environmental_observation', 'user_reported', 'Historic room temperature',
              ?, '2026-01-01 12:00:00')
  `).run(plantId, userId, JSON.stringify({
    measurement: { value, unit: "C", kind: "measured" }
  }));
}
db.prepare(`
  INSERT INTO plant_memory_events (
    plant_id, user_id, record_type, source_type, summary, event_data, occurred_at
  ) VALUES (?, ?, 'environmental_observation', 'user_reported', 'Historic room temperature',
            '{"measurement":{"value":75,"unit":"F","kind":"measured"}}', '2026-01-01 12:00:00')
`).run(plantId, userId);
db.prepare(`
  INSERT INTO plant_memory_events (
    plant_id, user_id, record_type, source_type, summary, event_data, occurred_at
  ) VALUES (?, ?, 'growth_milestone', 'user_reported', 'Malformed historic measure',
            '{"measurement":{"value":-4,"unit":"cm"}}', '2026-01-01 13:00:00')
`).run(plantId, userId);
db.prepare(`
  INSERT INTO plant_memory_events (
    plant_id, user_id, record_type, source_type, summary, event_data
  ) VALUES (?, ?, 'observation', 'user_reported', 'New leaf noted', '{}')
`).run(observedPlantId, userId);
const unlinkedAssessmentId = db.prepare(`
  INSERT INTO plant_memory_events (
    plant_id, user_id, record_type, source_type, summary, event_data
  ) VALUES (?, ?, 'diagnosis', 'ai_generated', 'Legacy assessment without lineage', '{}')
`).run(plantId, userId).lastInsertRowid;

const app = express();
app.use("/api/data-quality", require("../routes/dataQuality"));
const ownerToken = jwt.sign({ id: userId }, process.env.JWT_SECRET);

test("data-quality findings are evidence-backed, owner-scoped, and read-only", async t => {
  const server = await new Promise(resolve => {
    const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  const endpoint = `http://127.0.0.1:${server.address().port}/api/data-quality`;

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });

  const unauthenticated = await fetch(endpoint);
  assert.equal(unauthenticated.status, 401);
  assert.equal((await unauthenticated.json()).code, "AUTHENTICATION_REQUIRED");
  const invalidToken = await fetch(endpoint, {
    headers: { Authorization: "Bearer not-a-valid-token" }
  });
  assert.equal(invalidToken.status, 401);
  assert.equal((await invalidToken.json()).code, "INVALID_TOKEN");

  const eventCountBefore = db.prepare(
    "SELECT COUNT(*) AS count FROM plant_memory_events"
  ).get().count;
  const response = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${ownerToken}` }
  });
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.plantsChecked, 4);
  assert.match(report.scope, /not diagnoses or corrections/);
  assert.ok(report.generatedAt);
  assert.equal(report.staleObservationThresholdDays, 90);
  for (const code of [
    "incomplete_measurement_metadata",
    "impossible_growth_measurement",
    "inconsistent_measurement_units",
    "invalid_care_interval",
    "measurements_need_review",
    "missing_analysis_lineage",
    "missing_species",
    "no_observation_recorded",
    "possible_duplicate_records",
    "possible_duplicate_plants",
    "broken_relationships",
    "stale_observation"
  ]) {
    assert.ok(report.findings.some(item => item.code === code), `missing finding ${code}`);
  }
  assert.ok(report.findings.every(item =>
    item.plantId === undefined ||
    [plantId, noObservationPlantId, duplicatePlantId].includes(item.plantId)
  ));
  const brokenRelationshipFinding = report.findings.find(item => item.code === "broken_relationships");
  assert.doesNotMatch(JSON.stringify(brokenRelationshipFinding), new RegExp(String(otherPlantId)));
  const incompleteMeasurement = report.findings.find(
    item => item.code === "incomplete_measurement_metadata"
  );
  assert.equal(incompleteMeasurement.recordId, measurementEventId);
  assert.equal(incompleteMeasurement.evidence.measurement.value, 23);
  const missingLineage = report.findings.find(
    item => item.code === "missing_analysis_lineage"
  );
  assert.equal(missingLineage.recordId, unlinkedAssessmentId);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM plant_memory_events"
  ).get().count, eventCountBefore);
});
