const test = require("node:test");
const assert = require("node:assert/strict");
process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-only-secret-that-is-at-least-thirty-two-bytes";
process.env.GEMINI_API_KEY = "test-only-key";
const db = require("../database/db");
require("../database/schema");
const genai = require("@google/genai");
let request;
let providerText = "Bright indirect light is suggested [S1].";
genai.GoogleGenAI = class { constructor() { this.models = { generateContent: async r => { request = r; return { text: providerText }; } }; } };
const express = require("express");
const jwt = require("jsonwebtoken");
const { setConsent } = require("../services/privacyConsent");

test("research chat requires consent and supplies traceable catalog sources", async t => {
  const owner = Number(db.prepare("INSERT INTO users(name,email,password_hash) VALUES ('A','research@example.test','x')").run().lastInsertRowid);
  const app = express(); app.use(express.json()); app.use("/chat", require("../routes/chat"));
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const base = `http://127.0.0.1:${server.address().port}/chat`;
  const headers = { Authorization: `Bearer ${jwt.sign({ id: owner }, process.env.JWT_SECRET)}`, "Content-Type": "application/json" };
  const session = await (await fetch(`${base}/sessions`, { method: "POST", headers, body: JSON.stringify({ plant_id: null }) })).json();
  const send = () => fetch(`${base}/sessions/${session.session.id}/messages`, { method: "POST", headers, body: JSON.stringify({ message: "Pothos light", research: true }) });
  assert.equal((await send()).status, 428);
  assert.equal(request, undefined);
  setConsent(db, owner, "gemini_chat", true);
  const response = await send(); assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.researchSources[0].species, "Epipremnum aureum");
  assert.match(request.config.systemInstruction, /plants\.ces\.ncsu\.edu/);
  const lineage = db.prepare("SELECT input_references FROM ai_chat_lineage WHERE run_id = ?").get(result.lineageRunId);
  assert.equal(JSON.parse(lineage.input_references).researchSourceUrls.length, 1);
  const count = () => db.prepare("SELECT COUNT(*) AS n FROM ai_chat_messages").get().n;
  const savedCount = count();
  for (const invalid of ["Unsupported citation [S9].", "No reference provided.", "x".repeat(10001), "Bad" + String.fromCharCode(0) + "text"]) {
    providerText = invalid;
    assert.equal((await send()).status, 502);
    assert.equal(count(), savedCount);
  }
});
