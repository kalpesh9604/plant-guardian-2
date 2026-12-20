const express = require("express");
const bcrypt = require("bcryptjs");
const { rateLimit } = require("express-rate-limit");
const db = require("../database/db");
const authenticateToken = require("../middleware/authMiddleware");
const { listConsents, setConsent } = require("../services/privacyConsent");

const router = express.Router();
router.use(authenticateToken);

function sendError(req, res, status, code, message) {
  return res.status(status).json({
    code,
    message,
    requestId: req.requestId
  });
}

router.get("/consents", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(listConsents(db, req.user.id));
});

router.put("/consents/:purpose", (req, res) => {
  const { purpose } = req.params;
  const enabled = req.body?.enabled;
  if (!["gemini_chat", "gemini_image"].includes(purpose) || typeof enabled !== "boolean") {
    return sendError(
      req,
      res,
      400,
      "INVALID_CONSENT_UPDATE",
      "Choose a supported consent purpose and provide an enabled boolean."
    );
  }

  res.setHeader("Cache-Control", "no-store");
  res.json(setConsent(db, req.user.id, purpose, enabled));
});

async function writeChunk(res, value) {
  if (res.destroyed) return false;
  if (res.write(value)) return true;

  await new Promise((resolve, reject) => {
    const cleanup = () => {
      res.removeListener("drain", onDrain);
      res.removeListener("close", onClose);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new Error("Export response was closed."));
    };
    res.once("drain", onDrain);
    res.once("close", onClose);
  });
  return !res.destroyed;
}

async function writeArray(res, key, query, userId, map = row => row, comma = true) {
  if (comma) await writeChunk(res, ",");
  await writeChunk(res, `${JSON.stringify(key)}:[`);
  let first = true;
  for (const row of query.iterate(userId)) {
    if (!await writeChunk(res, `${first ? "" : ","}${JSON.stringify(map(row))}`)) return false;
    first = false;
  }
  return writeChunk(res, "]");
}

router.get("/export", async (req, res) => {
  const user = db.prepare(`
    SELECT id, name, email, created_at FROM users WHERE id = ?
  `).get(req.user.id);
  if (!user) {
    return sendError(req, res, 404, "ACCOUNT_NOT_FOUND", "Account not found.");
  }

  res.status(200);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="plant-guardian-data-export.json"');
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  await writeChunk(res, `{"formatVersion":1,"exportedAt":${JSON.stringify(new Date().toISOString())},"user":${JSON.stringify(user)}`);

  const collections = [
    ["plants", `SELECT * FROM plants WHERE user_id = ? ORDER BY id`],
    ["careRecords", `SELECT * FROM care_logs WHERE user_id = ? ORDER BY id`],
    ["reminders", `SELECT * FROM reminders WHERE user_id = ? ORDER BY id`],
    ["recommendations", `SELECT * FROM ai_recommendations WHERE user_id = ? ORDER BY id`],
    ["memoryEvents", `SELECT * FROM plant_memory_events WHERE user_id = ? ORDER BY id`],
    ["propagationRecords", `SELECT * FROM plant_propagation_records WHERE user_id = ? ORDER BY id`],
    ["soilSamples", `SELECT * FROM plant_soil_samples WHERE user_id = ? ORDER BY id`],
    ["careScenarios", `SELECT * FROM plant_care_scenarios WHERE user_id = ? ORDER BY id`],
    ["chatSessions", `SELECT * FROM ai_chat_sessions WHERE user_id = ? ORDER BY id`],
    ["chatMessages", `SELECT * FROM ai_chat_messages WHERE user_id = ? ORDER BY id`],
    ["chatLineage", `SELECT * FROM ai_chat_lineage WHERE user_id = ? ORDER BY created_at, run_id`],
    ["consents", `SELECT * FROM user_privacy_consents WHERE user_id = ? ORDER BY purpose`],
    ["consentHistory", `SELECT * FROM privacy_consent_history WHERE user_id = ? ORDER BY id`],
    ["analysisLineage", `SELECT * FROM analysis_lineage WHERE user_id = ? ORDER BY created_at, run_id`]
  ];

  for (const [key, sql] of collections) {
    if (!await writeArray(res, key, db.prepare(sql), req.user.id)) return;
  }

  const photoQuery = db.prepare(`
    SELECT id, plant_id, user_id, mime_type, size_bytes, image_data,
           photo_source, created_at
    FROM plant_photos WHERE user_id = ? ORDER BY id
  `);
  const photosWritten = await writeArray(
    res,
    "photos",
    photoQuery,
    req.user.id,
    photo => {
      const { image_data: imageData, ...metadata } = photo;
      return { ...metadata, image_base64: imageData.toString("base64") };
    }
  );
  if (photosWritten) {
    await writeChunk(res, "}");
    res.end();
  }
});

const deletionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: req => String(req.user.id)
});

router.delete("/account", deletionLimiter, async (req, res) => {
  const user = db.prepare(`
    SELECT email, password_hash FROM users WHERE id = ?
  `).get(req.user.id);
  if (!user) {
    return sendError(req, res, 404, "ACCOUNT_NOT_FOUND", "Account not found.");
  }

  const { currentPassword, confirmation } = req.body || {};
  if (
    typeof currentPassword !== "string" ||
    !currentPassword ||
    typeof confirmation !== "string" ||
    confirmation !== user.email
  ) {
    return sendError(
      req,
      res,
      400,
      "ACCOUNT_CONFIRMATION_REQUIRED",
      "Enter your current password and the email address on the account."
    );
  }

  if (!await bcrypt.compare(currentPassword, user.password_hash)) {
    return sendError(
      req,
      res,
      422,
      "ACCOUNT_CONFIRMATION_FAILED",
      "The password could not be verified. No account data was deleted."
    );
  }

  const deleted = db.prepare("DELETE FROM users WHERE id = ?").run(req.user.id);
  if (deleted.changes !== 1) {
    return sendError(req, res, 404, "ACCOUNT_NOT_FOUND", "Account not found.");
  }

  res.status(204).end();
});

module.exports = router;
