const test = require("node:test");
const assert = require("node:assert/strict");

process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-only-secret-that-is-at-least-thirty-two-bytes";

const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../database/db");
require("../database/schema");

const ownerId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Soil owner', 'soil-owner@example.test', 'test-hash')
`).run().lastInsertRowid;
const plantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Soil fern')
`).run(ownerId).lastInsertRowid;
const otherUserId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Other owner', 'soil-other@example.test', 'test-hash')
`).run().lastInsertRowid;
const otherPlantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Private fern')
`).run(otherUserId).lastInsertRowid;
const ownerToken = jwt.sign({ id: ownerId }, process.env.JWT_SECRET);
const otherToken = jwt.sign({ id: otherUserId }, process.env.JWT_SECRET);

const app = express();
app.use(express.json());
app.use("/api/soil", require("../routes/soil"));
app.use("/api/memory", require("../routes/memory"));

test("soil samples persist, paginate, appear in plant memory, and remain owner-scoped", async t => {
  const server = await new Promise(resolve => {
    const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const ownerHeaders = {
    Authorization: `Bearer ${ownerToken}`,
    "Content-Type": "application/json"
  };
  const otherHeaders = { Authorization: `Bearer ${otherToken}` };

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });

  const unauthenticated = await fetch(`${baseUrl}/soil/plants/${plantId}`);
  assert.equal(unauthenticated.status, 401);

  const foreignPlant = await fetch(`${baseUrl}/soil/plants/${plantId}`, {
    headers: otherHeaders
  });
  assert.equal(foreignPlant.status, 404);

  const invalidPh = await fetch(`${baseUrl}/soil/plants/${plantId}`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      sampled_at: "2026-03-01T10:00:00Z",
      ph_value: 15,
      ph_basis: "measured"
    })
  });
  assert.equal(invalidPh.status, 400);

  const missingBasis = await fetch(`${baseUrl}/soil/plants/${plantId}`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      sampled_at: "2026-03-01T10:00:00Z",
      ph_value: 6.4
    })
  });
  assert.equal(missingBasis.status, 400);

  const emptySample = await fetch(`${baseUrl}/soil/plants/${plantId}`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ sampled_at: "2026-03-01T10:00:00Z" })
  });
  assert.equal(emptySample.status, 400);

  const overlongField = await fetch(`${baseUrl}/soil/plants/${plantId}`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      sampled_at: "2026-03-01T10:00:00Z",
      medium: "x".repeat(121)
    })
  });
  assert.equal(overlongField.status, 400);

  const methodWithoutPh = await fetch(`${baseUrl}/soil/plants/${plantId}`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      sampled_at: "2026-03-01T10:00:00Z",
      medium: "Potting mix",
      ph_method: "Handheld meter"
    })
  });
  assert.equal(methodWithoutPh.status, 400);

  const firstResponse = await fetch(`${baseUrl}/soil/plants/${plantId}`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      sampled_at: "2026-03-01T10:00:00Z",
      medium: "Potting mix",
      texture: "Fine",
      drainage: "Drains freely",
      ph_value: 6.4,
      ph_basis: "measured",
      ph_method: "Handheld meter",
      notes: "Owner-reported sample"
    })
  });
  assert.equal(firstResponse.status, 201);
  const firstSample = (await firstResponse.json()).sample;
  assert.equal(firstSample.source_type, "user_reported");
  assert.equal(firstSample.ph_value, 6.4);
  assert.equal(firstSample.ph_basis, "measured");
  assert.equal(firstSample.sampled_at, "2026-03-01 10:00:00.000");

  const secondResponse = await fetch(`${baseUrl}/soil/plants/${plantId}`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      sampled_at: "2026-03-03T10:00:00Z",
      medium: "Coco coir"
    })
  });
  assert.equal(secondResponse.status, 201);
  const secondSample = (await secondResponse.json()).sample;

  const firstPage = await fetch(`${baseUrl}/soil/plants/${plantId}?limit=1`, {
    headers: ownerHeaders
  });
  assert.equal(firstPage.status, 200);
  const firstPageData = await firstPage.json();
  assert.equal(firstPageData.records[0].id, secondSample.id);
  assert.equal(firstPageData.hasMore, true);

  const secondPage = await fetch(
    `${baseUrl}/soil/plants/${plantId}?limit=1&cursor=${encodeURIComponent(firstPageData.nextCursor)}`,
    { headers: ownerHeaders }
  );
  const secondPageData = await secondPage.json();
  assert.deepEqual(secondPageData.records.map(record => record.id), [firstSample.id]);
  assert.equal(secondPageData.hasMore, false);

  const invalidCursor = await fetch(`${baseUrl}/soil/plants/${plantId}?cursor=invalid`, {
    headers: ownerHeaders
  });
  assert.equal(invalidCursor.status, 400);

  const timeline = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events?category=soil`,
    { headers: ownerHeaders }
  );
  const timelineData = await timeline.json();
  assert.equal(timeline.status, 200);
  assert.equal(timelineData.events.length, 2);
  assert.equal(timelineData.events[0].source_kind, "soil");
  assert.equal(timelineData.events[0].record_type, "soil_sample");
  assert.equal(timelineData.events[1].event_data.phValue, 6.4);

  const profile = await fetch(`${baseUrl}/memory/plants/${plantId}/profile`, {
    headers: ownerHeaders
  });
  assert.equal((await profile.json()).counts.soilSamples, 2);

  const foreignDelete = await fetch(`${baseUrl}/soil/${firstSample.id}`, {
    method: "DELETE",
    headers: otherHeaders
  });
  assert.equal(foreignDelete.status, 404);

  const deleted = await fetch(`${baseUrl}/soil/${secondSample.id}`, {
    method: "DELETE",
    headers: ownerHeaders
  });
  assert.equal(deleted.status, 204);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM plants WHERE id = ?"
  ).get(plantId).count, 1);
  const remainingTimeline = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events?category=soil`,
    { headers: ownerHeaders }
  );
  assert.equal((await remainingTimeline.json()).events.length, 1);
});
