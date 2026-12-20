const test = require("node:test");
const assert = require("node:assert/strict");
process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-only-secret-for-onboarding-validation-123";
process.env.GEMINI_API_KEY = "test-only-key";
const genai = require("@google/genai");
let response = JSON.stringify({ fields: { species: "Epipremnum aureum", commonName: "Golden pothos",
  humidity: "Uncertain" }, confidence: null, evidence: "Leaf shape suggests pothos.", alternatives: [] });
let calls = 0;
genai.GoogleGenAI = class { constructor() { this.models = { generateContent: async () => { calls++; return { text: response }; } }; } };
const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../database/db");
require("../database/schema");
const { setConsent } = require("../services/privacyConsent");

test("onboarding confirms scoped drafts, sources and private photos atomically", async t => {
  const user = name => Number(db.prepare("INSERT INTO users(name,email,password_hash) VALUES (?,?, 'x')")
    .run(name, name + "@example.test").lastInsertRowid);
  const owner = user("owner"), other = user("other");
  const headers = id => ({ Authorization: "Bearer " + jwt.sign({ id }, process.env.JWT_SECRET) });
  const app = express(); app.use(express.json()); app.use("/onboarding", require("../routes/onboarding"));
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/onboarding`;
  const json = (path, body, id = owner) => fetch(base + path, { method: "POST",
    headers: { ...headers(id), "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const png = Buffer.from([137,80,78,71,13,10,26,10]);
  const form = (fields, photo = png) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.append(key, value);
    data.append("photos", new Blob([photo], { type: "image/png" }), "leaf.png");
    return data;
  };
  const upload = (path, fields, id = owner, photo = png) => fetch(base + path, {
    method: "POST", headers: headers(id), body: form(fields, photo)
  });
  assert.equal((await fetch(base + "/suggest", { method: "POST" })).status, 401);
  assert.equal((await json("/suggest", {})).status, 400);
  assert.equal((await upload("/suggest", { consent: "true" })).status, 428);
  assert.equal(calls, 0);
  setConsent(db, owner, "gemini_image", true);
  assert.equal((await upload("/suggest", { consent: "true" }, owner, Buffer.from("bad"))).status, 400);
  const suggested = await (await upload("/suggest", { consent: "true" })).json();
  assert.equal(suggested.draft.provenance.family, "catalog");
  assert.equal(suggested.draft.provenance.humidity, "ai_suggestion");
  assert.equal(suggested.draft.provenance.toxicity, "unknown");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM plants").get().n, 0);
  const values = { ...suggested.draft.values, humidity: "Owner correction" };
  const payload = JSON.stringify({ confirmed: true, draftToken: suggested.draftToken, name: "My pothos", values, wateringDays: 7 });
  assert.equal((await upload("/confirm", { payload }, other)).status, 404);
  assert.equal((await upload("/confirm", { payload }, owner, Buffer.from([137,80,78,71,13,10,26,10,1]))).status, 400);
  const saved = await (await upload("/confirm", { payload })).json();
  const retry = await (await upload("/confirm", { payload })).json();
  assert.equal(retry.plant.id, saved.plant.id);
  const profile = await (await fetch(`${base}/plants/${saved.plant.id}/profile`, { headers: headers(owner) })).json();
  assert.equal(profile.profile.provenance.humidity, "user_confirmed");
  assert.equal(profile.profile.source.url, "https://plants.ces.ncsu.edu/plants/epipremnum-aureum/");
  assert.equal((await fetch(`${base}/plants/${saved.plant.id}/profile`, { headers: headers(other) })).status, 404);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM plant_photos").get().n, 1);
  response = '{"fields":{}}';
  assert.equal((await upload("/suggest", { consent: "true" })).status, 502);
  const local = await (await json("/suggest", { name: "pothos", mode: "local" })).json();
  assert.equal(local.draft.values.species, "Epipremnum aureum");
  assert.equal(calls, 2);
});
