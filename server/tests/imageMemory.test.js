const test = require("node:test");
const assert = require("node:assert/strict");

process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-only-secret-that-is-at-least-thirty-two-bytes";
process.env.GEMINI_API_KEY = "test-only-key";

const genai = require("@google/genai");
let responseText = JSON.stringify({
  plantIdentification: "Possible fern",
  scientificName: "Nephrolepis exaltata",
  identificationConfidence: null,
  identificationUncertainty: "The image only shows a few leaves.",
  needsMorePhotos: true,
  requestedPhotoAngles: ["whole plant"],
  summary: "Some leaves appear pale; more context is needed.",
  condition: "Unclear",
  possibleIssue: "Possible leaf discoloration",
  severity: "Unknown",
  visualEvidence: "Some leaves appear pale",
  observedSymptoms: ["pale leaves"],
  possibleCauses: [{
    category: "care",
    name: "Watering stress",
    explanation: "Possible, but not confirmed by a leaf image.",
    evidence: "Pale leaves are visible.",
    confidence: null
  }],
  visualComparison: "The leaf color appears similar in the reference photos.",
  recommendedActions: [{
    action: "Inspect soil moisture before watering.",
    rationale: "Avoid watering based on leaf color alone.",
    precautions: "Do not water if the soil is still moist.",
    reassessAfter: "Check again in a few days.",
    urgency: "routine"
  }],
  treatmentPrecautions: ["Avoid applying pesticides without identifying a pest."],
  expertAttention: "Seek expert help if symptoms spread rapidly.",
  limitations: "The image cannot confirm a diagnosis."
});
let capturedRequest;
genai.GoogleGenAI = class TestGoogleGenAI {
  constructor() {
    this.models = {
      generateContent: async request => {
        capturedRequest = request;
        return { text: responseText };
      }
    };
  }
};

const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../database/db");
require("../database/schema");
const { setConsent } = require("../services/privacyConsent");

const userId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Image memory user', 'image-memory@example.test', 'test-hash')
`).run().lastInsertRowid;
const plantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Fern')
`).run(userId).lastInsertRowid;
const otherUserId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Other image user', 'other-image@example.test', 'test-hash')
`).run().lastInsertRowid;
const otherPlantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Other fern')
`).run(otherUserId).lastInsertRowid;
const token = jwt.sign({ id: userId }, process.env.JWT_SECRET);
const priorImage = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a
]);
const saveReferencePhoto = (ownerId, targetPlantId) => db.prepare(`
  INSERT INTO plant_photos
    (plant_id, user_id, mime_type, size_bytes, image_data, photo_source)
  VALUES (?, ?, 'image/png', ?, ?, 'user_upload')
`).run(targetPlantId, ownerId, priorImage.length, priorImage).lastInsertRowid;
const olderPhotoId = saveReferencePhoto(userId, plantId);
const latestPhotoId = saveReferencePhoto(userId, plantId);
saveReferencePhoto(otherUserId, otherPlantId);
const priorDiagnosisId = db.prepare(`
  INSERT INTO plant_memory_events
    (plant_id, user_id, record_type, source_type, summary, event_data)
  VALUES (?, ?, 'diagnosis', 'ai_generated', 'Prior possible leaf issue',
          '{"analysis":{"possibleCauses":[{"name":"Leaf spot"}]}}')
`).run(plantId, userId).lastInsertRowid;
db.prepare(`
  INSERT INTO plant_memory_events
    (plant_id, user_id, record_type, source_type, summary, event_data)
  VALUES (?, ?, 'diagnosis', 'ai_generated', 'Private unrelated plant record',
          '{"analysis":{"possibleCauses":[{"name":"Do not disclose"}]}}')
`).run(otherPlantId, otherUserId);
const careRecordId = db.prepare(`
  INSERT INTO care_logs (plant_id, user_id, action_type, observation, notes)
  VALUES (?, ?, 'watering', 'Watered after checking soil', 'Owner recorded care')
`).run(plantId, userId).lastInsertRowid;

const app = express();
app.use("/api/ai", require("../routes/imageAnalysis"));
app.use("/api/memory", require("../routes/memory"));
app.use("/api/lineage", require("../routes/lineage"));

test("successful image assessment is saved as AI-generated memory without invented confidence", async t => {
  const validResponseText = responseText;
  const augmented = JSON.parse(responseText);
  augmented.unexpected = "untrusted field";
  augmented.possibleCauses[0].unexpected = "untrusted field";
  responseText = JSON.stringify(augmented);
  const server = await new Promise(resolve => {
    const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });

  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x00
  ]);
  const form = new FormData();
  form.append("image", new Blob([png], { type: "image/png" }), "fern.png");
  form.append("symptoms", JSON.stringify(["yellow leaves"]));
  const consentRequired = await fetch(`${baseUrl}/ai/${plantId}/image-analysis`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
  assert.equal(consentRequired.status, 428);
  assert.equal((await consentRequired.json()).code, "AI_CONSENT_REQUIRED");
  assert.equal(capturedRequest, undefined);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM plant_memory_events WHERE plant_id = ?"
  ).get(plantId).count, 1);
  setConsent(db, userId, "gemini_image", true);

  const response = await fetch(`${baseUrl}/ai/${plantId}/image-analysis`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.analysis.unexpected, undefined);
  assert.equal(result.analysis.possibleCauses[0].unexpected, undefined);
  assert.equal(result.analysis.possibleIssue, "Possible leaf discoloration");
  assert.equal(result.analysis.recommendations[0], "Inspect soil moisture before watering.");
  assert.equal(result.userReportedSymptoms[0], "yellow leaves");
  assert.deepEqual(result.memoryComparison.previousPhotos.map(photo => photo.id), [
    latestPhotoId,
    olderPhotoId
  ]);
  assert.equal(result.memoryComparison.previousAssessmentsReviewed.length, 1);
  assert.equal(result.memoryComparison.careRecordsReviewed, 1);
  const prompt = capturedRequest.contents.filter(item => typeof item === "string").join("\n");
  assert.match(prompt, /yellow leaves/);
  assert.match(prompt, /Prior possible leaf issue/);
  assert.match(prompt, /Owner recorded care/);
  assert.doesNotMatch(prompt, /Private unrelated plant record|Do not disclose/);
  assert.equal(
    capturedRequest.contents.filter(item => item && item.inlineData).length,
    3
  );

  const event = db.prepare(`
    SELECT * FROM plant_memory_events WHERE id = ?
  `).get(result.memoryEventId);
  assert.equal(event.record_type, "diagnosis");
  assert.equal(event.source_type, "ai_generated");
  assert.equal(event.confidence, null);
  const savedEvent = JSON.parse(event.event_data);
  assert.equal(savedEvent.assessmentType, "Gemini AI Plant Doctor assessment");
  assert.deepEqual(savedEvent.userReportedSymptoms, ["yellow leaves"]);
  assert.equal(savedEvent.memoryComparison.previousPhotosCompared, 2);
  assert.equal(savedEvent.lineageRunId, result.lineageRunId);

  const lineage = db.prepare(`
    SELECT * FROM analysis_lineage WHERE run_id = ?
  `).get(result.lineageRunId);
  assert.equal(lineage.user_id, userId);
  assert.equal(lineage.plant_id, plantId);
  assert.equal(lineage.output_event_id, event.id);
  assert.equal(lineage.operation, "ai_plant_doctor");
  assert.equal(lineage.source_type, "ai_generated");
  assert.equal(lineage.provider, "google_gemini");
  assert.equal(lineage.replayability, "traceable_only");
  const inputReferences = JSON.parse(lineage.input_references);
  assert.deepEqual(inputReferences.memoryEventIds, [priorDiagnosisId]);
  assert.deepEqual(inputReferences.careRecordIds, [careRecordId]);
  assert.deepEqual(inputReferences.referencePhotoIds, [latestPhotoId, olderPhotoId]);
  assert.match(inputReferences.currentImageSha256, /^[a-f0-9]{64}$/);
  assert.match(inputReferences.promptSha256, /^[a-f0-9]{64}$/);
  const outputReferences = JSON.parse(lineage.output_references);
  assert.equal(outputReferences.memoryEventId, event.id);
  assert.equal(outputReferences.photoId, result.photoId);

  const nonReplayable = await fetch(
    `${baseUrl}/lineage/${result.lineageRunId}/replay`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` }
    }
  );
  assert.equal(nonReplayable.status, 409);
  assert.equal((await nonReplayable.json()).code, "REPLAY_NOT_SUPPORTED");

  const photo = db.prepare(`
    SELECT * FROM plant_photos WHERE id = ?
  `).get(result.photoId);
  assert.equal(photo.photo_source, "ai_analysis");
  assert.deepEqual(photo.image_data, png);

  const diagnosisTimeline = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events?category=diagnoses`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const timeline = await diagnosisTimeline.json();
  assert.equal(timeline.events.length, 2);
  assert.ok(timeline.events.some(item => item.id === result.memoryEventId));
  assert.ok(timeline.events.every(item => item.source_type === "ai_generated"));
  assert.ok(timeline.events.some(item => item.id === result.memoryEventId && item.confidence === null));

  responseText = JSON.stringify({ invalid: true });
  const invalidModelResponse = await fetch(`${baseUrl}/ai/${plantId}/doctor`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
  assert.equal(invalidModelResponse.status, 502);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM plant_memory_events WHERE plant_id = ?"
  ).get(plantId).count, 2);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM plant_photos WHERE plant_id = ?"
  ).get(plantId).count, 3);

  const providerRequestBeforeRevocation = capturedRequest;
  setConsent(db, userId, "gemini_image", false);
  const revokedConsent = await fetch(`${baseUrl}/ai/${plantId}/image-analysis`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
  assert.equal(revokedConsent.status, 428);
  assert.equal(capturedRequest, providerRequestBeforeRevocation);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM plant_photos WHERE plant_id = ?"
  ).get(plantId).count, 3);

  const unauthenticated = await fetch(`${baseUrl}/ai/${plantId}/doctor`, {
    method: "POST",
    body: form
  });
  assert.equal(unauthenticated.status, 401);

  const crossUser = await fetch(`${baseUrl}/ai/${otherPlantId}/doctor`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
  assert.equal(crossUser.status, 404);

  responseText = validResponseText;
  setConsent(db, userId, "gemini_image", true);
  db.prepare("UPDATE plant_memory_events SET occurred_at = '2025-01-01 12:00:00' WHERE id = ?").run(priorDiagnosisId);
  const treatmentId = Number(db.prepare(`INSERT INTO plant_memory_events
    (plant_id, user_id, record_type, source_type, summary, event_data, occurred_at)
    VALUES (?, ?, 'treatment_performed', 'user_reported', 'Checked drainage', '{}', '2025-01-02 12:00:00')`
  ).run(plantId, userId).lastInsertRowid);
  const foreignId = db.prepare("SELECT id FROM plant_memory_events WHERE plant_id = ?").get(otherPlantId).id;
  function followUpForm(overrides = {}) {
    const body = new FormData();
    body.append("image", new Blob([png], { type: "image/png" }), "fern.png");
    body.append("symptoms", JSON.stringify(["pale leaves"]));
    body.append("follow_up", JSON.stringify({ assessmentId: priorDiagnosisId,
      occurredAt: "2025-01-03T12:00:00Z", changes: "New leaves look greener",
      outcome: "improved", treatmentId, ...overrides }));
    return body;
  }
  const postFollowUp = overrides => fetch(`${baseUrl}/ai/${plantId}/image-analysis`, {
    method: "POST", headers: { Authorization: `Bearer ${token}` }, body: followUpForm(overrides)
  });
  const requestBeforeInvalid = capturedRequest;
  for (const overrides of [{ assessmentId: foreignId }, { assessmentId: treatmentId },
    { occurredAt: "2024-12-31T12:00:00Z" }, { occurredAt: "2025-01-01T12:00:00Z" },
    { treatmentId: priorDiagnosisId }, { occurredAt: "2025-01-01T18:00:00Z" }, { outcome: "confirmed" }]) {
    assert.equal((await postFollowUp(overrides)).status, 400);
  }
  assert.equal(capturedRequest, requestBeforeInvalid);
  const followUpResponse = await postFollowUp({});
  assert.equal(followUpResponse.status, 200);
  const followUpResult = await followUpResponse.json();
  const savedFollowUp = db.prepare("SELECT * FROM plant_memory_events WHERE id = ?").get(followUpResult.memoryEventId);
  assert.equal(savedFollowUp.related_event_id, Number(priorDiagnosisId));
  assert.equal(savedFollowUp.occurred_at, "2025-01-03 12:00:00.000");
  assert.equal(JSON.parse(savedFollowUp.event_data).followUp.treatmentId, treatmentId);
  assert.match(capturedRequest.contents.filter(item => typeof item === "string").join("\n"), /New leaves look greener/);
  const followUpLineage = db.prepare("SELECT input_references FROM analysis_lineage WHERE run_id = ?").get(followUpResult.lineageRunId);
  assert.equal(JSON.parse(followUpLineage.input_references).baselineAssessmentId, Number(priorDiagnosisId));
});
