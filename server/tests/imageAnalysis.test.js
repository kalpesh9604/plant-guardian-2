const test = require("node:test");
const assert = require("node:assert/strict");

process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-only-secret-that-is-at-least-thirty-two-bytes";

const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../database/db");
require("../database/schema");
const imageAnalysisRouter = require("../routes/imageAnalysis");

const userId = db.prepare(`
  INSERT INTO users (name, email, password_hash)
  VALUES ('Image test user', 'image-test@example.test', 'test-hash')
`).run().lastInsertRowid;
const plantId = db.prepare(`
  INSERT INTO plants (user_id, name, species)
  VALUES (?, 'Fern', 'Boston fern')
`).run(userId).lastInsertRowid;
const token = jwt.sign({ id: userId }, process.env.JWT_SECRET);

const app = express();
app.use("/api/ai", imageAnalysisRouter);

test("validates image media type, content signature, and size", async t => {
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const server = await new Promise(resolve => {
    const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  const endpoint = `http://127.0.0.1:${server.address().port}/api/ai/${plantId}/image-analysis`;
  const upload = async (content, type, filename = "plant-image") => {
    const form = new FormData();
    form.append("image", new Blob([content], { type }), filename);
    return fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form
    });
  };

  t.after(async () => {
    if (previousGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = previousGeminiKey;
    }
    await new Promise(resolve => server.close(resolve));
    db.close();
  });

  const spoofedPng = await upload(Buffer.from("not an image"), "image/png", "plant.png");
  assert.equal(spoofedPng.status, 400);
  assert.match((await spoofedPng.json()).message, /does not match/);

  const unsupportedType = await upload(Buffer.from("image"), "image/gif", "plant.gif");
  assert.equal(unsupportedType.status, 400);

  const validPngSignature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a
  ]);
  const withoutGeminiKey = await upload(validPngSignature, "image/png", "plant.png");
  assert.equal(withoutGeminiKey.status, 503);

  const oversized = await upload(
    Buffer.alloc(5 * 1024 * 1024 + 1),
    "image/png",
    "large.png"
  );
  assert.equal(oversized.status, 413);
});
