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
  VALUES ('Memory owner', 'memory-owner@example.test', 'test-hash')
`).run().lastInsertRowid;
const plantId = db.prepare(`
  INSERT INTO plants (user_id, name, species, watering_interval_days)
  VALUES (?, 'Fern', 'Boston fern', 7)
`).run(ownerId).lastInsertRowid;
const parentPlantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Parent fern')
`).run(ownerId).lastInsertRowid;
const siblingPlantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Sibling fern')
`).run(ownerId).lastInsertRowid;
const otherUserId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Other owner', 'memory-other@example.test', 'test-hash')
`).run().lastInsertRowid;
const otherPlantId = db.prepare(`
  INSERT INTO plants (user_id, name) VALUES (?, 'Other plant')
`).run(otherUserId).lastInsertRowid;
const ownerToken = jwt.sign({ id: ownerId }, process.env.JWT_SECRET);
const otherToken = jwt.sign({ id: otherUserId }, process.env.JWT_SECRET);

const app = express();
app.use(express.json());
app.use("/api/memory", require("../routes/memory"));
app.use("/api/propagation", require("../routes/propagation"));
app.use("/api/ai", require("../routes/ai"));
app.use("/api/plants", require("../routes/plants"));

test("plant memory APIs persist records, isolate owners, and paginate the unified timeline", async t => {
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

  const unauthenticated = await fetch(`${baseUrl}/memory/plants/${plantId}/profile`);
  assert.equal(unauthenticated.status, 401);

  const foreignProfile = await fetch(
    `${baseUrl}/memory/plants/${plantId}/profile`,
    { headers: otherHeaders }
  );
  assert.equal(foreignProfile.status, 404);

  const emptyProfile = await fetch(
    `${baseUrl}/memory/plants/${otherPlantId}/profile`,
    { headers: otherHeaders }
  );
  const emptyData = await emptyProfile.json();
  assert.equal(emptyData.counts.memoryEvents, 0);
  assert.equal(emptyData.counts.careRecords, 0);
  assert.equal(emptyData.counts.propagationRecords, 0);
  assert.equal(emptyData.latestHealth, null);
  assert.equal(emptyData.latestDiagnosis, null);

  const unauthenticatedPropagation = await fetch(
    `${baseUrl}/propagation/plants/${plantId}`
  );
  assert.equal(unauthenticatedPropagation.status, 401);
  const propagationResponse = await fetch(
    `${baseUrl}/propagation/plants/${plantId}`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        parent_plant_id: parentPlantId,
        method: "cutting",
        started_at: "2026-03-01T10:00:00.000Z",
        notes: "One cutting started by the owner."
      })
    }
  );
  assert.equal(propagationResponse.status, 201);
  const propagation = (await propagationResponse.json()).propagation;
  assert.equal(propagation.parent_name, "Parent fern");
  assert.equal(propagation.child_name, "Fern");
  assert.equal(propagation.status, "in_progress");
  assert.equal(propagation.started_at, "2026-03-01 10:00:00.000");
  const secondPropagation = await fetch(
    `${baseUrl}/propagation/plants/${siblingPlantId}`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        parent_plant_id: parentPlantId,
        method: "division",
        status: "survived",
        started_at: "2026-03-02T10:00:00.000Z",
        outcome_at: "2026-03-15T10:00:00.000Z"
      })
    }
  );
  assert.equal(secondPropagation.status, 201);
  const siblingPropagation = (await secondPropagation.json()).propagation;

  const foreignPropagation = await fetch(
    `${baseUrl}/propagation/plants/${plantId}`,
    { headers: otherHeaders }
  );
  assert.equal(foreignPropagation.status, 404);
  const foreignParentPropagation = await fetch(
    `${baseUrl}/propagation/plants/${plantId}`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        parent_plant_id: otherPlantId,
        method: "cutting",
        started_at: "2026-03-01T10:00:00.000Z"
      })
    }
  );
  assert.equal(foreignParentPropagation.status, 404);
  const invalidMethodPropagation = await fetch(
    `${baseUrl}/propagation/plants/${siblingPlantId}`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        method: "invented",
        started_at: "2026-03-01T10:00:00.000Z"
      })
    }
  );
  assert.equal(invalidMethodPropagation.status, 400);
  const missingStartPropagation = await fetch(
    `${baseUrl}/propagation/plants/${siblingPlantId}`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ method: "seed" })
    }
  );
  assert.equal(missingStartPropagation.status, 400);
  const invalidPropagationPage = await fetch(
    `${baseUrl}/propagation/plants/${parentPlantId}?limit=51`,
    { headers: ownerHeaders }
  );
  assert.equal(invalidPropagationPage.status, 400);
  const invalidPropagationCursor = await fetch(
    `${baseUrl}/propagation/plants/${parentPlantId}?cursor=not-a-cursor`,
    { headers: ownerHeaders }
  );
  assert.equal(invalidPropagationCursor.status, 400);
  const firstParentPage = await fetch(
    `${baseUrl}/propagation/plants/${parentPlantId}?limit=1`,
    { headers: ownerHeaders }
  );
  assert.equal(firstParentPage.status, 200);
  const firstParentPageData = await firstParentPage.json();
  assert.equal(firstParentPageData.records.length, 1);
  assert.equal(firstParentPageData.hasMore, true);
  const secondParentPage = await fetch(
    `${baseUrl}/propagation/plants/${parentPlantId}?limit=1&cursor=${encodeURIComponent(firstParentPageData.nextCursor)}`,
    { headers: ownerHeaders }
  );
  const secondParentPageData = await secondParentPage.json();
  assert.equal(secondParentPageData.records.length, 1);
  assert.equal(secondParentPageData.hasMore, false);
  const deletedSiblingPropagation = await fetch(
    `${baseUrl}/propagation/${siblingPropagation.id}`,
    { method: "DELETE", headers: ownerHeaders }
  );
  assert.equal(deletedSiblingPropagation.status, 204);
  const remainingSiblingPlant = await fetch(
    `${baseUrl}/plants/${siblingPlantId}`,
    { headers: ownerHeaders }
  );
  assert.equal(remainingSiblingPlant.status, 200);

  const updatedPropagation = await fetch(
    `${baseUrl}/propagation/${propagation.id}`,
    {
      method: "PATCH",
      headers: ownerHeaders,
      body: JSON.stringify({
        status: "failed",
        outcome_at: "2026-03-08T10:00:00.000Z"
      })
    }
  );
  assert.equal(updatedPropagation.status, 200);
  const updatedPropagationRecord = (await updatedPropagation.json()).propagation;
  assert.equal(updatedPropagationRecord.status, "failed");
  assert.equal(updatedPropagationRecord.outcome_at, "2026-03-08 10:00:00.000");
  const emptyPropagationUpdate = await fetch(
    `${baseUrl}/propagation/${propagation.id}`,
    {
      method: "PATCH",
      headers: ownerHeaders,
      body: JSON.stringify({})
    }
  );
  assert.equal(emptyPropagationUpdate.status, 400);
  const foreignPropagationUpdate = await fetch(
    `${baseUrl}/propagation/${propagation.id}`,
    {
      method: "PATCH",
      headers: otherHeaders,
      body: JSON.stringify({ status: "survived" })
    }
  );
  assert.equal(foreignPropagationUpdate.status, 404);
  const foreignPropagationDelete = await fetch(
    `${baseUrl}/propagation/${propagation.id}`,
    {
      method: "DELETE",
      headers: otherHeaders
    }
  );
  assert.equal(foreignPropagationDelete.status, 404);

  const duplicatePropagation = await fetch(
    `${baseUrl}/propagation/plants/${plantId}`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        parent_plant_id: parentPlantId,
        method: "division",
        started_at: "2026-03-09T10:00:00.000Z"
      })
    }
  );
  assert.equal(duplicatePropagation.status, 409);

  const archived = await fetch(`${baseUrl}/plants/${plantId}`, {
    method: "PUT",
    headers: ownerHeaders,
    body: JSON.stringify({ status: "archived" })
  });
  assert.equal((await archived.json()).plant.status, "archived");
  const foreignArchive = await fetch(`${baseUrl}/plants/${plantId}`, {
    method: "PUT",
    headers: { ...otherHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "archived" })
  });
  assert.equal(foreignArchive.status, 404);
  const restored = await fetch(`${baseUrl}/plants/${plantId}`, {
    method: "PUT",
    headers: ownerHeaders,
    body: JSON.stringify({ status: "active" })
  });
  assert.equal((await restored.json()).plant.status, "active");

  const observationResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "observation",
        summary: "New leaf appeared",
        details: "Observed by the plant owner.",
        observation_context: "light_response",
        occurred_at: "2025-03-01T10:00:00.000Z"
      })
    }
  );
  assert.equal(observationResponse.status, 201);
  const observation = (await observationResponse.json()).event;
  assert.equal(observation.source_type, "user_reported");
  assert.equal(observation.confidence, null);
  assert.equal(observation.event_data.details, "Observed by the plant owner.");
  assert.equal(observation.event_data.observationContext, "light_response");

  const environmentalResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "environmental_observation",
        summary: "Soil reading recorded",
        measurement: {
          value: 6.4,
          unit: "pH",
          kind: "measured",
          type: "soil_ph",
          method: "Handheld meter"
        }
      })
    }
  );
  assert.equal(environmentalResponse.status, 201);
  const environmentalEvent = (await environmentalResponse.json()).event;
  assert.equal(environmentalEvent.source_type, "user_reported");
  assert.deepEqual(environmentalEvent.event_data.measurement, {
    value: 6.4,
    unit: "pH",
    kind: "measured",
    type: "soil_ph",
    method: "Handheld meter"
  });

  const invalidMeasurementType = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "environmental_observation",
        summary: "Invalid measurement type",
        measurement: {
          value: 1,
          unit: "unit",
          kind: "measured",
          type: "confirmed_diagnosis"
        }
      })
    }
  );
  assert.equal(invalidMeasurementType.status, 400);

  const invalidMeasurementMethod = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "environmental_observation",
        summary: "Invalid measurement method",
        measurement: {
          value: 1,
          unit: "unit",
          kind: "measured",
          method: "m".repeat(121)
        }
      })
    }
  );
  assert.equal(invalidMeasurementMethod.status, 400);

  const estimatedMeasurement = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "environmental_observation",
        summary: "Owner estimate",
        measurement: {
          value: 40,
          unit: "%",
          kind: "estimated",
          type: "soil_moisture"
        }
      })
    }
  );
  assert.equal(estimatedMeasurement.status, 201);
  assert.equal(
    (await estimatedMeasurement.json()).event.event_data.measurement.kind,
    "estimated"
  );

  const lifecycleResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "growth_milestone",
        summary: "First flower opened",
        reported_stage: "flowering",
        occurred_at: "2025-03-03T08:30:00.000Z"
      })
    }
  );
  assert.equal(lifecycleResponse.status, 201);
  const lifecycleEvent = (await lifecycleResponse.json()).event;
  assert.equal(lifecycleEvent.source_type, "user_reported");
  assert.equal(lifecycleEvent.event_data.reportedStage, "flowering");
  assert.equal(lifecycleEvent.occurred_at, "2025-03-03 08:30:00.000");

  const invalidStageResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "growth_milestone",
        summary: "Unvalidated lifecycle stage",
        reported_stage: "diagnosed"
      })
    }
  );
  assert.equal(invalidStageResponse.status, 400);

  const forgedDiagnosis = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "diagnosis",
        summary: "Confirmed disease",
        source_type: "ai_generated"
      })
    }
  );
  assert.equal(forgedDiagnosis.status, 400);
  const emptyRequest = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    { method: "POST", headers: ownerHeaders }
  );
  assert.equal(emptyRequest.status, 400);

  const treatmentResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "treatment_performed",
        summary: "Removed affected leaves",
        occurred_at: "2025-03-02T10:00:00.000Z"
      })
    }
  );
  assert.equal(treatmentResponse.status, 201);
  const treatment = (await treatmentResponse.json()).event;

  const outcomeResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "treatment_outcome",
        summary: "Fewer spots were observed",
        outcome: "improved",
        related_event_id: treatment.id,
        occurred_at: "2025-03-05T10:00:00.000Z"
      })
    }
  );
  assert.equal(outcomeResponse.status, 201);

  const foreignTreatmentOutcome = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events`,
    {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        record_type: "treatment_outcome",
        summary: "Foreign treatment",
        outcome: "improved",
        related_event_id: 999999
      })
    }
  );
  assert.equal(foreignTreatmentOutcome.status, 400);

  for (let index = 0; index < 2; index += 1) {
    const assessment = await fetch(`${baseUrl}/ai/${plantId}/analyze`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ symptoms: [] })
    });
    assert.equal(assessment.status, 200);
    assert.equal((await assessment.json()).analysisType, "Rule-based plant care assessment");
  }

  const profileResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/profile`,
    { headers: otherHeaders }
  );
  assert.equal(profileResponse.status, 404);
  const ownerProfileResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/profile`,
    { headers: { Authorization: `Bearer ${ownerToken}` } }
  );
  const profile = await ownerProfileResponse.json();
  assert.equal(profile.counts.propagationRecords, 1);
  assert.equal(profile.latestHealth.source_type, "rule_based");
  assert.equal(profile.latestHealth.confidence, null);
  assert.equal(profile.latestHealth.event_data.healthStatus, "Good");
  assert.ok(profile.insights.some(insight =>
    insight.id === "repeated-watering-concerns" && insight.evidence.length === 2
  ));
  assert.ok(profile.insights.some(insight =>
    insight.title === "Improvement reported after treatment" && insight.evidence.length === 2
  ));

  const invalidCategory = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events?category=unverified`,
    { headers: { Authorization: `Bearer ${ownerToken}` } }
  );
  assert.equal(invalidCategory.status, 400);

  const oversizedPage = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events?limit=51`,
    { headers: { Authorization: `Bearer ${ownerToken}` } }
  );
  assert.equal(oversizedPage.status, 400);

  const pages = [];
  let cursor = "";
  do {
    const url = new URL(`${baseUrl}/memory/plants/${plantId}/events`);
    url.searchParams.set("limit", "2");
    if (cursor) url.searchParams.set("cursor", cursor);
    const pageResponse = await fetch(url, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(pageResponse.status, 200);
    const page = await pageResponse.json();
    pages.push(...page.events);
    cursor = page.nextCursor || "";
    assert.equal(page.hasMore, Boolean(cursor));
  } while (cursor);

  assert.ok(pages.length >= 5);
  assert.ok(pages.some(event =>
    event.record_type === "propagation" &&
    event.event_data.status === "failed" &&
    event.event_data.parentName === "Parent fern"
  ));
  assert.equal(new Set(pages.map(event => `${event.source_kind}:${event.id}`)).size, pages.length);
  for (let index = 1; index < pages.length; index += 1) {
    assert.ok(pages[index - 1].occurred_at >= pages[index].occurred_at);
  }
  assert.equal(
    pages.find(event => event.source_kind === "memory" && event.id === observation.id).source_type,
    "user_reported"
  );

  const emptyTimeline = await fetch(
    `${baseUrl}/memory/plants/${otherPlantId}/events`,
    { headers: otherHeaders }
  );
  const emptyTimelineData = await emptyTimeline.json();
  assert.deepEqual(emptyTimelineData.events, []);
  assert.equal(emptyTimelineData.hasMore, false);

  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x00
  ]);
  const form = new FormData();
  form.append("image", new Blob([png], { type: "image/png" }), "plant.png");
  const uploadResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/photos`,
    { method: "POST", headers: { Authorization: `Bearer ${ownerToken}` }, body: form }
  );
  assert.equal(uploadResponse.status, 201);
  const { photo } = await uploadResponse.json();
  assert.equal(photo.size_bytes, png.length);

  const contentResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/photos/${photo.id}/content`,
    { headers: { Authorization: `Bearer ${ownerToken}` } }
  );
  assert.equal(contentResponse.status, 200);
  assert.equal(contentResponse.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Buffer.from(await contentResponse.arrayBuffer()), png);

  const foreignPhoto = await fetch(
    `${baseUrl}/memory/plants/${plantId}/photos/${photo.id}/content`,
    { headers: otherHeaders }
  );
  assert.equal(foreignPhoto.status, 404);

  const badForm = new FormData();
  badForm.append("image", new Blob(["not png"], { type: "image/png" }), "spoof.png");
  const badPhoto = await fetch(
    `${baseUrl}/memory/plants/${plantId}/photos`,
    { method: "POST", headers: { Authorization: `Bearer ${ownerToken}` }, body: badForm }
  );
  assert.equal(badPhoto.status, 400);

  const unauthenticatedRootZone = await fetch(
    `${baseUrl}/memory/plants/${plantId}/root-zone-observations`,
    { method: "POST", body: new FormData() }
  );
  assert.equal(unauthenticatedRootZone.status, 401);

  const foreignRootZoneForm = new FormData();
  foreignRootZoneForm.append("summary", "Foreign inspection");
  foreignRootZoneForm.append("root_visibility", "visible");
  const foreignRootZone = await fetch(
    `${baseUrl}/memory/plants/${plantId}/root-zone-observations`,
    {
      method: "POST",
      headers: otherHeaders,
      body: foreignRootZoneForm
    }
  );
  assert.equal(foreignRootZone.status, 404);

  const invalidRootZoneForm = new FormData();
  invalidRootZoneForm.append("summary", "Incomplete dimensions");
  invalidRootZoneForm.append("root_visibility", "visible");
  invalidRootZoneForm.append("container_width", "8");
  invalidRootZoneForm.append("container_unit", "cm");
  const invalidRootZone = await fetch(
    `${baseUrl}/memory/plants/${plantId}/root-zone-observations`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: invalidRootZoneForm
    }
  );
  assert.equal(invalidRootZone.status, 400);

  const qualityWithoutImageForm = new FormData();
  qualityWithoutImageForm.append("summary", "No image attached");
  qualityWithoutImageForm.append("root_visibility", "unknown");
  qualityWithoutImageForm.append("image_quality", "clear");
  const qualityWithoutImage = await fetch(
    `${baseUrl}/memory/plants/${plantId}/root-zone-observations`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: qualityWithoutImageForm
    }
  );
  assert.equal(qualityWithoutImage.status, 400);

  const rootZoneForm = new FormData();
  rootZoneForm.append("summary", "Inspected exposed roots during repotting");
  rootZoneForm.append("occurred_at", "2026-03-10T09:30:00.000Z");
  rootZoneForm.append("root_visibility", "partially_visible");
  rootZoneForm.append("root_notes", "A few roots were visible at the edge of the soil.");
  rootZoneForm.append("drainage_notes", "Water drained from the base after watering.");
  rootZoneForm.append("container_width", "12");
  rootZoneForm.append("container_height", "18");
  rootZoneForm.append("container_unit", "cm");
  rootZoneForm.append("image_quality", "partly_clear");
  rootZoneForm.append("image", new Blob([png], { type: "image/png" }), "roots.png");
  const rootZoneResponse = await fetch(
    `${baseUrl}/memory/plants/${plantId}/root-zone-observations`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: rootZoneForm
    }
  );
  assert.equal(rootZoneResponse.status, 201);
  const rootZoneResult = await rootZoneResponse.json();
  assert.equal(rootZoneResult.event.record_type, "observation");
  assert.equal(rootZoneResult.event.source_type, "user_reported");
  assert.equal(rootZoneResult.event.confidence, null);
  assert.equal(rootZoneResult.event.photo_id, rootZoneResult.photo.id);
  assert.deepEqual(rootZoneResult.event.event_data, {
    observationContext: "root_zone",
    rootZone: {
      visibility: "partially_visible",
      rootNotes: "A few roots were visible at the edge of the soil.",
      drainageNotes: "Water drained from the base after watering.",
      containerDimensions: { width: 12, height: 18, unit: "cm" },
      imageQuality: "partly_clear"
    }
  });
  assert.equal(rootZoneResult.photo.photo_source, "user_upload");

  const rootZoneTimeline = await fetch(
    `${baseUrl}/memory/plants/${plantId}/events?category=root_zone`,
    { headers: ownerHeaders }
  );
  assert.equal(rootZoneTimeline.status, 200);
  const rootZoneTimelineData = await rootZoneTimeline.json();
  assert.equal(rootZoneTimelineData.events.length, 1);
  assert.equal(rootZoneTimelineData.events[0].photo_id, rootZoneResult.photo.id);
  assert.equal(rootZoneTimelineData.events[0].event_data.rootZone.visibility, "partially_visible");

  const rootZonePhotoContent = await fetch(
    `${baseUrl}/memory/plants/${plantId}/photos/${rootZoneResult.photo.id}/content`,
    { headers: ownerHeaders }
  );
  assert.equal(rootZonePhotoContent.status, 200);
  assert.deepEqual(Buffer.from(await rootZonePhotoContent.arrayBuffer()), png);

  const foreignRootZonePhoto = await fetch(
    `${baseUrl}/memory/plants/${plantId}/photos/${rootZoneResult.photo.id}/content`,
    { headers: otherHeaders }
  );
  assert.equal(foreignRootZonePhoto.status, 404);

  const rootZonePhotoList = await fetch(
    `${baseUrl}/memory/plants/${plantId}/photos`,
    { headers: ownerHeaders }
  );
  assert.ok((await rootZonePhotoList.json()).photos.some(item => item.id === rootZoneResult.photo.id));
});
