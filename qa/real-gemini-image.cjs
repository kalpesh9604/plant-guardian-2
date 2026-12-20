// Opt-in live check. Run with a real image and set the consent variable.
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { createRequire } = require("node:module");

const root = path.join(__dirname, "..");
const serverRequire = createRequire(path.join(root, "server", "package.json"));
const dotenv = serverRequire("dotenv");
dotenv.config({ path: path.join(root, "server", ".env") });

async function main() {
  if (process.env.PLANT_QA_REAL_GEMINI_IMAGE_CONSENT !== "YES") {
    console.log("Skipped. Set PLANT_QA_REAL_GEMINI_IMAGE_CONSENT=YES to authorize a live image request.");
    return;
  }
  if (!process.env.GEMINI_API_KEY?.trim()) {
    console.error("GEMINI_API_KEY is missing.");
    process.exitCode = 1;
    return;
  }

  const imageArgumentIndex = process.argv.indexOf("--image");
  const imagePath = imageArgumentIndex >= 0 ? process.argv[imageArgumentIndex + 1] : null;
  let image;
  let mimeType = "image/png";
  if (imagePath) {
    const resolved = path.resolve(imagePath);
    if (!fs.existsSync(resolved)) throw new Error("The supplied image file does not exist.");
    image = fs.readFileSync(resolved);
    const extension = path.extname(resolved).toLowerCase();
    mimeType = extension === ".jpg" || extension === ".jpeg"
      ? "image/jpeg"
      : extension === ".webp"
        ? "image/webp"
        : "image/png";
  } else {
    image = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=",
      "base64"
    );
  }
  if (image.length > 5 * 1024 * 1024) throw new Error("Image must be 5 MB or smaller.");

  process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  const express = serverRequire("express");
  const jwt = serverRequire("jsonwebtoken");
  const db = require("../server/database/db");
  require("../server/database/schema");
  const { setConsent } = require("../server/services/privacyConsent");

  const userId = Number(db.prepare(
    "INSERT INTO users(name,email,password_hash) VALUES ('Gemini image QA','gemini-image-qa@example.test','unused')"
  ).run().lastInsertRowid);
  const plantId = Number(db.prepare(
    "INSERT INTO plants(user_id,name,species) VALUES (?, 'QA plant', 'Test plant')"
  ).run(userId).lastInsertRowid);
  setConsent(db, userId, "gemini_image", true);

  const app = express();
  app.use("/api/ai", require("../server/routes/imageAnalysis"));
  const server = await new Promise(resolve => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });

  try {
    const form = new FormData();
    form.append("image", new Blob([image], { type: mimeType }), "plant-image" +
      (mimeType === "image/jpeg" ? ".jpg" : mimeType === "image/webp" ? ".webp" : ".png"));
    form.append("symptoms", "[]");
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/ai/${plantId}/image-analysis`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${jwt.sign({ id: userId }, process.env.JWT_SECRET)}`
        },
        body: form
      }
    );
    const body = await response.json().catch(() => null);
    if (response.ok) {
      if (!body?.analysis || typeof body.analysis.summary !== "string") {
        throw new Error("Provider response did not contain a usable analysis.");
      }
      console.log("Live Gemini image upload and analysis check passed.");
      return;
    }
    const status = Number(response.status);
    console.error(`Live Gemini image check failed (HTTP ${status}).`);
    process.exitCode = 1;
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
}

main().catch(error => {
  const providerStatus = Number(error?.status || error?.error?.code);
  console.error(`Live Gemini image check could not complete${Number.isInteger(providerStatus) ? ` (provider ${providerStatus})` : ""}.`);
  process.exitCode = 1;
});
