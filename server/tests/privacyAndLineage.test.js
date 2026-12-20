const test = require("node:test");
const assert = require("node:assert/strict");

process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-only-secret-that-is-at-least-thirty-two-bytes";

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../database/db");
require("../database/schema");

const password = "test-account-password";
const ownerId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Privacy owner', 'privacy-owner@example.test', ?)
`).run(bcrypt.hashSync(password, 4)).lastInsertRowid;
const plantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Export fern')
`).run(ownerId).lastInsertRowid;
const parentPlantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Export parent')
`).run(ownerId).lastInsertRowid;
const propagationId = db.prepare(`
  INSERT INTO plant_propagation_records (
    user_id, parent_plant_id, parent_name_snapshot, child_plant_id,
    method, status, started_at
  ) VALUES (?, ?, 'Export parent', ?, 'cutting', 'in_progress', '2026-03-01 10:00:00')
`).run(ownerId, parentPlantId, plantId).lastInsertRowid;
const soilSampleId = db.prepare(`
  INSERT INTO plant_soil_samples (
    plant_id, user_id, sampled_at, medium, ph_value, ph_basis
  ) VALUES (?, ?, '2026-03-01 10:00:00', 'Potting mix', 6.4, 'measured')
`).run(plantId, ownerId).lastInsertRowid;
const eventId = db.prepare(`
  INSERT INTO plant_memory_events (
    plant_id, user_id, record_type, source_type, summary, event_data
  ) VALUES (?, ?, 'observation', 'user_reported', 'Owner note', '{}')
`).run(plantId, ownerId).lastInsertRowid;
const photo = Buffer.from([1, 2, 3, 4]);
db.prepare(`
  INSERT INTO plant_photos (
    plant_id, user_id, mime_type, size_bytes, image_data, photo_source
  ) VALUES (?, ?, 'image/png', ?, ?, 'user_upload')
`).run(plantId, ownerId, photo.length, photo);
const otherId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Other account', 'privacy-other@example.test', ?)
`).run(bcrypt.hashSync(password, 4)).lastInsertRowid;
db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Private fern')
`).run(otherId);
const runId = "00000000-0000-4000-8000-000000000001";
db.prepare(`
  INSERT INTO analysis_lineage (
    run_id, user_id, plant_id, output_event_id, operation, source_type,
    ruleset_version, input_references, input_snapshot, output_references,
    limitations, replayability
  ) VALUES (?, ?, ?, ?, 'rule_based_assessment', 'rule_based',
            'plantAI-v1', '{}', '{}', '{}', '[]', 'deterministic')
`).run(runId, ownerId, plantId, eventId);
const sessionId = db.prepare(`
  INSERT INTO ai_chat_sessions (user_id) VALUES (?)
`).run(ownerId).lastInsertRowid;
const userMessageId = db.prepare(`
  INSERT INTO ai_chat_messages (session_id, user_id, role, content)
  VALUES (?, ?, 'user', 'Private chat prompt')
`).run(sessionId, ownerId).lastInsertRowid;
const assistantMessageId = db.prepare(`
  INSERT INTO ai_chat_messages (session_id, user_id, role, content)
  VALUES (?, ?, 'assistant', 'Private generated answer')
`).run(sessionId, ownerId).lastInsertRowid;
const chatRunId = "00000000-0000-4000-8000-000000000002";
db.prepare(`
  INSERT INTO ai_chat_lineage (
    run_id, user_id, session_id, user_message_id, assistant_message_id,
    provider, model, prompt_version, input_references, input_snapshot,
    output_references, limitations, replayability
  ) VALUES (?, ?, ?, ?, ?, 'google_gemini', 'test-model', 'chat-v1',
            ?, ?, ?, '[]', 'traceable_only')
`).run(
  chatRunId,
  ownerId,
  sessionId,
  userMessageId,
  assistantMessageId,
  JSON.stringify({ priorMessageIds: [], currentUserMessageId: userMessageId }),
  JSON.stringify({ inputMessageSha256: "a".repeat(64) }),
  JSON.stringify({ assistantMessageId })
);

const app = express();
app.use(express.json());
app.use("/api/privacy", require("../routes/privacy"));
app.use("/api/lineage", require("../routes/lineage"));
const ownerToken = jwt.sign({ id: ownerId }, process.env.JWT_SECRET);
const otherToken = jwt.sign({ id: otherId }, process.env.JWT_SECRET);

test("privacy consent, lineage, export, and deletion are owner-scoped", async t => {
  const server = await new Promise(resolve => {
    const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const auth = token => ({ Authorization: `Bearer ${token}` });

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });

  const initialConsents = await fetch(`${baseUrl}/privacy/consents`, {
    headers: auth(ownerToken)
  });
  assert.equal(initialConsents.status, 200);
  const consentView = await initialConsents.json();
  assert.ok(consentView.consents.every(consent => consent.enabled === false));

  const enabled = await fetch(`${baseUrl}/privacy/consents/gemini_chat`, {
    method: "PUT",
    headers: { ...auth(ownerToken), "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: true })
  });
  assert.equal(enabled.status, 200);
  const enabledData = await enabled.json();
  assert.equal(enabledData.consents.find(item => item.purpose === "gemini_chat").enabled, true);
  assert.equal(enabledData.history.length, 1);
  assert.equal(enabledData.history[0].enabled, 1);

  const otherConsents = await fetch(`${baseUrl}/privacy/consents`, {
    headers: auth(otherToken)
  });
  assert.ok((await otherConsents.json()).consents.every(consent => !consent.enabled));

  const ownerLineage = await fetch(`${baseUrl}/lineage/${runId}`, {
    headers: auth(ownerToken)
  });
  assert.equal(ownerLineage.status, 200);
  assert.equal((await ownerLineage.json()).lineage.run_id, runId);
  const foreignLineage = await fetch(`${baseUrl}/lineage/${runId}`, {
    headers: auth(otherToken)
  });
  assert.equal(foreignLineage.status, 404);
  const invalidLineage = await fetch(`${baseUrl}/lineage/not-a-uuid`, {
    headers: auth(ownerToken)
  });
  assert.equal(invalidLineage.status, 400);
  const ownerChatLineage = await fetch(`${baseUrl}/lineage/chat/${chatRunId}`, {
    headers: auth(ownerToken)
  });
  assert.equal(ownerChatLineage.status, 200);
  assert.equal((await ownerChatLineage.json()).lineage.run_id, chatRunId);
  const otherChatLineage = await fetch(`${baseUrl}/lineage/chat/${chatRunId}`, {
    headers: auth(otherToken)
  });
  assert.equal(otherChatLineage.status, 404);

  const exported = await fetch(`${baseUrl}/privacy/export`, {
    headers: auth(ownerToken)
  });
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("cache-control"), /no-store/);
  const exportData = await exported.json();
  assert.equal(exportData.user.email, "privacy-owner@example.test");
  assert.deepEqual(exportData.plants.map(plant => plant.name), ["Export fern", "Export parent"]);
  assert.equal(exportData.memoryEvents[0].id, eventId);
  assert.equal(exportData.propagationRecords[0].id, propagationId);
  assert.equal(exportData.soilSamples[0].id, soilSampleId);
  assert.equal(exportData.photos[0].image_base64, photo.toString("base64"));
  assert.equal(exportData.analysisLineage[0].run_id, runId);
  assert.equal(exportData.chatLineage[0].run_id, chatRunId);
  assert.equal(
    JSON.parse(exportData.chatLineage[0].input_snapshot).inputMessageSha256,
    "a".repeat(64)
  );
  assert.equal(JSON.stringify(exportData).includes("Private fern"), false);

  const badConfirmation = await fetch(`${baseUrl}/privacy/account`, {
    method: "DELETE",
    headers: { ...auth(ownerToken), "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword: password, confirmation: "wrong@example.test" })
  });
  assert.equal(badConfirmation.status, 400);
  const badPassword = await fetch(`${baseUrl}/privacy/account`, {
    method: "DELETE",
    headers: { ...auth(ownerToken), "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword: "wrong-password", confirmation: "privacy-owner@example.test" })
  });
  assert.equal(badPassword.status, 422);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users WHERE id = ?").get(ownerId).count, 1);

  const deleted = await fetch(`${baseUrl}/privacy/account`, {
    method: "DELETE",
    headers: { ...auth(ownerToken), "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword: password, confirmation: "privacy-owner@example.test" })
  });
  assert.equal(deleted.status, 204);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users WHERE id = ?").get(ownerId).count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM analysis_lineage WHERE user_id = ?").get(ownerId).count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM ai_chat_lineage WHERE user_id = ?").get(ownerId).count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM plant_propagation_records WHERE user_id = ?").get(ownerId).count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM plant_soil_samples WHERE user_id = ?").get(ownerId).count, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM plants WHERE user_id = ?").get(otherId).count, 1);
  const invalidatedToken = await fetch(`${baseUrl}/privacy/consents`, {
    headers: auth(ownerToken)
  });
  assert.equal(invalidatedToken.status, 401);
  assert.equal((await invalidatedToken.json()).code, "ACCOUNT_UNAVAILABLE");
});
