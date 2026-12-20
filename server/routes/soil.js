const express = require("express");
const db = require("../database/db");
const authenticateToken = require("../middleware/authMiddleware");

const router = express.Router();
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

router.use(authenticateToken);

function parseId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseTimestamp(value) {
  if (typeof value !== "string" || value.length > 40) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp)
    ? new Date(timestamp).toISOString().replace("T", " ").replace("Z", "")
    : null;
}

function parseLimit(value) {
  if (value === undefined) return DEFAULT_PAGE_SIZE;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const limit = Number(value);
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= MAX_PAGE_SIZE
    ? limit
    : null;
}

function parseCursor(value) {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.length > 300) return false;
  try {
    const cursor = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (
      typeof cursor.sampledAt !== "string" ||
      !Number.isFinite(Date.parse(cursor.sampledAt)) ||
      !Number.isSafeInteger(cursor.id) ||
      cursor.id < 1
    ) return false;
    return cursor;
  } catch {
    return false;
  }
}

function makeCursor(record) {
  return Buffer.from(JSON.stringify({
    sampledAt: record.sampled_at,
    id: record.id
  })).toString("base64url");
}

function getOwnedPlant(plantId, userId) {
  return db.prepare(`
    SELECT id FROM plants WHERE id = ? AND user_id = ?
  `).get(plantId, userId);
}

function getSample(sampleId, userId) {
  return db.prepare(`
    SELECT id, plant_id, user_id, sampled_at, source_type, medium, texture,
           drainage, ph_value, ph_basis, ph_method, notes, created_at, updated_at
    FROM plant_soil_samples
    WHERE id = ? AND user_id = ?
  `).get(sampleId, userId);
}

function optionalText(body, field, maxLength) {
  const value = body[field];
  if (value === undefined || value === null) return { valid: true, value: null };
  if (typeof value !== "string" || value.trim().length > maxLength) {
    return { valid: false, value: null };
  }
  return { valid: true, value: value.trim() || null };
}

router.get("/plants/:plantId", (req, res) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });
  if (!getOwnedPlant(plantId, req.user.id)) {
    return res.status(404).json({ message: "Plant not found." });
  }

  const limit = parseLimit(req.query.limit);
  if (!limit) return res.status(400).json({ message: "Limit must be between 1 and 50." });
  const cursor = parseCursor(req.query.cursor);
  if (cursor === false) return res.status(400).json({ message: "Invalid pagination cursor." });

  const rows = db.prepare(`
    SELECT id, plant_id, user_id, sampled_at, source_type, medium, texture,
           drainage, ph_value, ph_basis, ph_method, notes, created_at, updated_at
    FROM plant_soil_samples
    WHERE plant_id = ? AND user_id = ?
      AND (
        ? IS NULL OR sampled_at < ? OR
        (sampled_at = ? AND id < ?)
      )
    ORDER BY sampled_at DESC, id DESC
    LIMIT ?
  `).all(
    plantId,
    req.user.id,
    cursor ? cursor.sampledAt : null,
    cursor?.sampledAt || null,
    cursor?.sampledAt || null,
    cursor?.id || null,
    limit + 1
  );
  const hasMore = rows.length > limit;
  const records = rows.slice(0, limit);
  res.json({
    records,
    nextCursor: hasMore ? makeCursor(records[records.length - 1]) : null,
    hasMore
  });
});

router.post("/plants/:plantId", (req, res) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });
  if (!getOwnedPlant(plantId, req.user.id)) {
    return res.status(404).json({ message: "Plant not found." });
  }

  const body = req.body || {};
  const sampledAt = parseTimestamp(body.sampled_at);
  if (!sampledAt) return res.status(400).json({ message: "A valid sample date is required." });

  const fields = {
    medium: optionalText(body, "medium", 120),
    texture: optionalText(body, "texture", 120),
    drainage: optionalText(body, "drainage", 500),
    phMethod: optionalText(body, "ph_method", 120),
    notes: optionalText(body, "notes", 2000)
  };
  if (Object.values(fields).some(field => !field.valid)) {
    return res.status(400).json({ message: "Soil sample text fields exceed their limits or have invalid types." });
  }

  const hasPhValue = body.ph_value !== undefined && body.ph_value !== null && body.ph_value !== "";
  const phValue = hasPhValue ? body.ph_value : null;
  const phBasis = body.ph_basis;
  if (
    (hasPhValue && (
      typeof phValue !== "number" ||
      !Number.isFinite(phValue) ||
      phValue < 0 ||
      phValue > 14 ||
      !["measured", "estimated"].includes(phBasis)
    )) ||
    (!hasPhValue && (
      (phBasis !== undefined && phBasis !== null && phBasis !== "") ||
      fields.phMethod.value
    ))
  ) {
    return res.status(400).json({ message: "Provide a soil pH from 0 to 14 with its measured-or-estimated basis and optional method." });
  }

  if (
    !fields.medium.value &&
    !fields.texture.value &&
    !fields.drainage.value &&
    !fields.notes.value &&
    phValue === null
  ) {
    return res.status(400).json({ message: "Enter at least one soil detail or measurement." });
  }

  const result = db.prepare(`
    INSERT INTO plant_soil_samples (
      plant_id, user_id, sampled_at, source_type, medium, texture, drainage,
      ph_value, ph_basis, ph_method, notes
    ) VALUES (?, ?, ?, 'user_reported', ?, ?, ?, ?, ?, ?, ?)
  `).run(
    plantId,
    req.user.id,
    sampledAt,
    fields.medium.value,
    fields.texture.value,
    fields.drainage.value,
    phValue,
    phValue === null ? null : phBasis,
    fields.phMethod.value,
    fields.notes.value
  );
  res.status(201).json({ sample: getSample(result.lastInsertRowid, req.user.id) });
});

router.delete("/:sampleId", (req, res) => {
  const sampleId = parseId(req.params.sampleId);
  if (!sampleId) return res.status(400).json({ message: "Invalid soil sample ID." });
  if (!getSample(sampleId, req.user.id)) {
    return res.status(404).json({ message: "Soil sample not found." });
  }
  db.prepare(`
    DELETE FROM plant_soil_samples WHERE id = ? AND user_id = ?
  `).run(sampleId, req.user.id);
  res.status(204).end();
});

module.exports = router;
