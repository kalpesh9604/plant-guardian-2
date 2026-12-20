const test = require("node:test");
const assert = require("node:assert/strict");
process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-only-secret-that-is-at-least-thirty-two-bytes";
const db = require("../database/db");
require("../database/schema");
const jwt = require("jsonwebtoken");
const express = require("express");
const { buildPlantIntelligence, detectAnomalies } = require("../services/plantIntelligence");

test("state derives dated evidence and flags only comparable recorded measurements", async t => {
  const owner = Number(db.prepare("INSERT INTO users(name,email,password_hash) VALUES ('A','a@example.test','x')").run().lastInsertRowid);
  const other = Number(db.prepare("INSERT INTO users(name,email,password_hash) VALUES ('B','b@example.test','x')").run().lastInsertRowid);
  const plant = Number(db.prepare("INSERT INTO plants(user_id,name) VALUES (?, 'Fern')").run(owner).lastInsertRowid);
  const foreign = Number(db.prepare("INSERT INTO plants(user_id,name) VALUES (?, 'Private')").run(other).lastInsertRowid);
  const insert = db.prepare(`INSERT INTO plant_memory_events
    (plant_id,user_id,record_type,source_type,summary,event_data,occurred_at) VALUES (?,?,'environmental_observation','user_reported','Reading',?,?)`);
  for (const [index, value] of [20, 20, 20, 35].entries()) {
    insert.run(plant, owner, JSON.stringify({ measurement: { type: "air_temperature", unit: "°C", kind: "measured", value } }), `2025-01-0${index + 1} 12:00:00`);
  }
  const state = buildPlantIntelligence(db, { id: plant, user_id: owner, name: "Fern" });
  assert.equal(state.current["environment:air_temperature"].value.value, 35);
  assert.equal(state.previous["environment:air_temperature"].value.value, 20);
  assert.equal(state.changes.length, 1);
  assert.equal(state.anomalies[0].type, "measurement_change");
  assert.ok(state.missing.includes("soilPh"));
  assert.equal(detectAnomalies([{ type: "environmental_observation", data: { measurement: { type: "air_temperature", value: 99, unit: "°F", kind: "measured" } } }]).length, 0);
  const app = express();
  app.use(express.json());
  app.use("/api/intelligence", require("../routes/intelligence"));
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/intelligence`;
  const headers = { Authorization: `Bearer ${jwt.sign({ id: owner }, process.env.JWT_SECRET)}` };
  assert.equal((await fetch(`${url}/plants/${plant}`)).status, 401);
  assert.equal((await fetch(`${url}/plants/${foreign}`, { headers })).status, 404);
  const collection = await (await fetch(`${url}/collection`, { headers })).json();
  assert.deepEqual(collection.entries.map(item => item.plant.id), [plant]);
  const post = (path, body) => fetch(`${url}${path}`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const get = path => fetch(`${url}${path}`, { headers });
  assert.equal((await get("/collection/summary")).status, 200);
  const library = await (await get("/botanical-library?q=Araceae")).json();
  assert.deepEqual(library.profiles.map(p => p.species).sort(),
    ["Epipremnum aureum", "Monstera deliciosa", "Philodendron hederaceum", "Zamioculcas zamiifolia"].sort());
  assert.ok(library.profiles.every(p => p.url.startsWith("https://")));
  assert.ok((await (await get("/research?q=pothos")).json()).profiles.length);
  const plan = { name: "Weekly", wateringDays: 7, light: "indirect", soil: "", nutrients: "" };
  const preferences = { maxWateringsPerWeek: 1, preferredWateringDays: 7, preferredLight: "indirect" };
  const ranked = await (await post(`/plants/${plant}/compare-plans`, { plans: [plan, { ...plan, wateringDays: 2 }], preferences })).json();
  assert.equal(ranked.ranked[0].plan.wateringDays, 7);
  assert.equal(ranked.context.environment.at(-1).measurement.value, 35);
  assert.ok(ranked.context.missing.includes("Recent care activities"));
  assert.equal((await post(`/plants/${plant}/scenarios`, { plan, assumptions: "Hypothetical schedule" })).status, 201);
  assert.equal((await post(`/plants/${foreign}/scenarios`, { plan, assumptions: "No" })).status, 404);
  assert.equal((await post(`/plants/${plant}/scenarios`, { plan, assumptions: "" })).status, 400);
  assert.equal((await post(`/plants/${plant}/graph`, { from: { type: "symptom", name: "Yellow leaves" },
    to: { type: "disease", name: "Possible issue" }, relation: "contradicts", citation: { title: "Source", url: "https://example.org/source" } })).status, 201);
  const graph = await (await get(`/plants/${plant}/graph`)).json();
  assert.equal(graph.edges[0].relation, "contradicts");
  assert.equal((await post(`/plants/${plant}/graph`, { from: { type: "symptom", name: "A" },
    to: { type: "disease", name: "B" }, relation: "supports", citation: { title: "Bad", url: "javascript:alert(1)" } })).status, 400);
  assert.equal((await post(`/plants/${plant}/graph`, { from: { type: "symptom", name: "A" },
    to: { type: "symptom", name: " a " }, relation: "supports", citation: { title: "Source", url: "https://example.org" } })).status, 400);
  const report = await (await get(`/plants/${plant}/report`)).json();
  assert.equal(report.scenarios.length, 1);
  assert.equal((await get(`/plants/${foreign}/report`)).status, 404);
  const photo = db.prepare(`INSERT INTO plant_photos(plant_id,user_id,mime_type,size_bytes,image_data,photo_source,created_at)
    VALUES (?,?,'image/png',1,?,'user_upload',?)`);
  const first = Number(photo.run(plant, owner, Buffer.from([1]), "2025-01-01 00:00:00").lastInsertRowid);
  const second = Number(photo.run(plant, owner, Buffer.from([1]), "2025-02-01 00:00:00").lastInsertRowid);
  assert.equal((await post(`/plants/${plant}/visual-comparisons`, { beforeId: first, afterId: second, notes: "New leaf" })).status, 201);
  assert.equal((await post(`/plants/${plant}/visual-comparisons`, { beforeId: second, afterId: first, notes: "Reversed" })).status, 400);
  assert.equal((await (await get(`/plants/${plant}/visual-comparisons`)).json()).reports.length, 1);
  const region = { x: 10, y: 10, width: 50, height: 50 };
  assert.equal((await post(`/plants/${plant}/visual-comparisons`, { beforeId: first, afterId: second, notes: "Bad region", regions: [region, { ...region, width: 99 }] })).status, 400);
  assert.equal((await post(`/plants/${plant}/visual-comparisons`, { beforeId: first, afterId: second, notes: "Selected leaves", regions: [region, region] })).status, 201);
  assert.deepEqual((await (await get(`/plants/${plant}/visual-comparisons`)).json()).reports[0].comparison.regions, [region, region]);
  assert.equal((await post(`/plants/${plant}/care-evidence`, { assessmentId: 999, actionIndex: 0, treatmentId: 999, outcomeId: 999 })).status, 400);
  const { saveEvent } = require("../services/plantMemory");
  const event = (type, data, date, relatedEventId = null, plantId = plant, userId = owner) => saveEvent(db, {
    plantId, userId, recordType: type, sourceType: "user_reported", summary: type,
    eventData: data, occurredAt: date, relatedEventId
  });
  const links = [];
  for (const month of ["03", "04"]) {
    const assessmentId = event("health_assessment", { recommendations: [{ action: "Check soil" }] }, `2025-${month}-01 12:00:00`);
    const treatmentId = event("treatment_performed", {}, `2025-${month}-02 12:00:00`);
    const outcomeId = event("treatment_outcome", { outcome: "improved" }, `2025-${month}-03 12:00:00`, treatmentId);
    const link = { assessmentId, actionIndex: 0, treatmentId, outcomeId };
    assert.equal((await post(`/plants/${plant}/care-evidence`, link)).status, 201);
    links.push(link);
  }
  assert.equal((await post(`/plants/${plant}/care-evidence`, { ...links[0], outcomeId: links[1].outcomeId })).status, 400);
  const care = await (await get(`/plants/${plant}/care-evidence`)).json();
  assert.equal(care.linked.length, 2);
  assert.equal(care.suggestions[0].improved, 2);
  assert.equal(care.resilience.reportedImproved, 2);
  const foreignPhoto = Number(photo.run(foreign, other, Buffer.from([1]), "2024-01-01 00:00:00").lastInsertRowid);
  assert.equal((await post(`/plants/${plant}/visual-comparisons`, { beforeId: foreignPhoto, afterId: second, notes: "Private" })).status, 400);
});

test("image summaries label whole-frame pixels and reject invalid buffers", async () => {
  const { summarizePixels } = await import("../../src/services/imageComparison.js");
  const result = summarizePixels(Uint8Array.from([0, 200, 0, 255, 230, 230, 0, 255, 0, 0, 0, 0]), 3, 1);
  assert.equal(result.pixels, 2);
  assert.equal(result.green, 50);
  assert.equal(result.yellow, 50);
  assert.throws(() => summarizePixels(new Uint8Array(1), 1, 1));
});
