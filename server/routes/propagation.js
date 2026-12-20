const express = require("express");
const db = require("../database/db");
const authenticateToken = require("../middleware/authMiddleware");

const router = express.Router();
const methods = new Set([
  "seed",
  "cutting",
  "division",
  "air_layering",
  "offset",
  "grafting",
  "tissue_culture",
  "other"
]);
const statuses = new Set(["in_progress", "survived", "failed", "unknown"]);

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
  if (value === undefined) return 20;
  if (!/^\d+$/.test(value)) return null;
  const limit = Number(value);
  return Number.isSafeInteger(limit) && limit >= 1 && limit <= 50 ? limit : null;
}

function parseCursor(value) {
  if (value === undefined) return null;
  if (typeof value !== "string" || value.length > 300) return false;
  try {
    const cursor = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (
      typeof cursor.startedAt !== "string" ||
      !Number.isFinite(Date.parse(cursor.startedAt)) ||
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
    startedAt: record.started_at,
    id: record.id
  })).toString("base64url");
}

function ownedPlant(plantId, userId) {
  return db.prepare(`
    SELECT id, name FROM plants WHERE id = ? AND user_id = ?
  `).get(plantId, userId);
}

function getRecord(recordId, userId) {
  return db.prepare(`
    SELECT record.id, record.parent_plant_id,
           COALESCE(parent.name, record.parent_name_snapshot) AS parent_name,
           record.child_plant_id, child.name AS child_name, record.method,
           record.status, record.started_at, record.outcome_at, record.notes,
           record.created_at, record.updated_at
    FROM plant_propagation_records AS record
    LEFT JOIN plants AS parent
      ON parent.id = record.parent_plant_id AND parent.user_id = record.user_id
    JOIN plants AS child
      ON child.id = record.child_plant_id AND child.user_id = record.user_id
    WHERE record.id = ? AND record.user_id = ?
  `).get(recordId, userId);
}

router.get("/plants/:plantId", (req, res) => {
  const plantId = parseId(req.params.plantId);
  if (!plantId) return res.status(400).json({ message: "Invalid plant ID." });
  if (!ownedPlant(plantId, req.user.id)) {
    return res.status(404).json({ message: "Plant not found." });
  }

  const limit = parseLimit(req.query.limit);
  if (!limit) return res.status(400).json({ message: "Limit must be between 1 and 50." });
  const cursor = parseCursor(req.query.cursor);
  if (cursor === false) return res.status(400).json({ message: "Invalid pagination cursor." });

  const rows = db.prepare(`
    SELECT record.id, record.parent_plant_id,
           COALESCE(parent.name, record.parent_name_snapshot) AS parent_name,
           record.child_plant_id, child.name AS child_name, record.method,
           record.status, record.started_at, record.outcome_at, record.notes,
           record.created_at, record.updated_at
    FROM plant_propagation_records AS record
    LEFT JOIN plants AS parent
      ON parent.id = record.parent_plant_id AND parent.user_id = record.user_id
    JOIN plants AS child
      ON child.id = record.child_plant_id AND child.user_id = record.user_id
    WHERE record.user_id = ?
      AND (record.parent_plant_id = ? OR record.child_plant_id = ?)
      AND (
        ? IS NULL OR record.started_at < ? OR
        (record.started_at = ? AND record.id < ?)
      )
    ORDER BY record.started_at DESC, record.id DESC
    LIMIT ?
  `).all(
    req.user.id,
    plantId,
    plantId,
    cursor ? cursor.startedAt : null,
    cursor?.startedAt || null,
    cursor?.startedAt || null,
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

router.post("/plants/:childPlantId", (req, res) => {
  const childPlantId = parseId(req.params.childPlantId);
  if (!childPlantId) {
    return res.status(400).json({ message: "Invalid child plant ID." });
  }
  const child = ownedPlant(childPlantId, req.user.id);
  if (!child) return res.status(404).json({ message: "Plant not found." });

  const body = req.body || {};
  const parentPlantId = body.parent_plant_id == null
    ? null
    : parseId(body.parent_plant_id);
  if (body.parent_plant_id != null && !parentPlantId) {
    return res.status(400).json({ message: "Invalid parent plant ID." });
  }
  if (parentPlantId === childPlantId) {
    return res.status(400).json({ message: "A plant cannot be its own propagation parent." });
  }
  const parent = parentPlantId ? ownedPlant(parentPlantId, req.user.id) : null;
  if (parentPlantId && !parent) {
    return res.status(404).json({ message: "Parent plant not found." });
  }
  if (!methods.has(body.method)) {
    return res.status(400).json({ message: "Choose a supported propagation method." });
  }
  const status = body.status === undefined ? "in_progress" : body.status;
  if (!statuses.has(status)) {
    return res.status(400).json({ message: "Choose a supported propagation status." });
  }
  const startedAt = parseTimestamp(body.started_at);
  if (!startedAt) {
    return res.status(400).json({ message: "A valid propagation start date is required." });
  }
  const outcomeAt = body.outcome_at == null ? null : parseTimestamp(body.outcome_at);
  if (body.outcome_at != null && !outcomeAt) {
    return res.status(400).json({ message: "Invalid propagation outcome date." });
  }
  if (status === "in_progress" && outcomeAt) {
    return res.status(400).json({ message: "An in-progress propagation cannot have an outcome date." });
  }
  if (
    body.notes != null &&
    (typeof body.notes !== "string" || body.notes.trim().length > 2000)
  ) {
    return res.status(400).json({ message: "Notes must be 2000 characters or fewer." });
  }

  let result;
  try {
    result = db.prepare(`
      INSERT INTO plant_propagation_records (
        user_id, parent_plant_id, parent_name_snapshot, child_plant_id,
        method, status, started_at, outcome_at, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.user.id,
      parentPlantId,
      parent?.name || null,
      childPlantId,
      body.method,
      status,
      startedAt,
      outcomeAt,
      body.notes?.trim() || null
    );
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ message: "A propagation origin is already recorded for this plant." });
    }
    throw error;
  }

  res.status(201).json({ propagation: getRecord(result.lastInsertRowid, req.user.id) });
});

router.patch("/:recordId", (req, res) => {
  const recordId = parseId(req.params.recordId);
  if (!recordId) return res.status(400).json({ message: "Invalid propagation record ID." });
  const existing = getRecord(recordId, req.user.id);
  if (!existing) return res.status(404).json({ message: "Propagation record not found." });

  const body = req.body || {};
  if (!["status", "outcome_at", "notes"].some(field => field in body)) {
    return res.status(400).json({ message: "Provide a propagation result, outcome date, or notes to update." });
  }
  const status = body.status === undefined ? existing.status : body.status;
  if (!statuses.has(status)) {
    return res.status(400).json({ message: "Choose a supported propagation status." });
  }
  let outcomeAt = body.outcome_at === undefined
    ? existing.outcome_at
    : body.outcome_at == null || body.outcome_at === ""
      ? null
      : parseTimestamp(body.outcome_at);
  if (body.outcome_at !== undefined && body.outcome_at != null &&
      body.outcome_at !== "" && !outcomeAt) {
    return res.status(400).json({ message: "Invalid propagation outcome date." });
  }
  if (status === "in_progress") {
    if (body.outcome_at != null && body.outcome_at !== "") {
      return res.status(400).json({ message: "An in-progress propagation cannot have an outcome date." });
    }
    outcomeAt = null;
  }
  if (
    body.notes !== undefined &&
    body.notes != null &&
    (typeof body.notes !== "string" || body.notes.trim().length > 2000)
  ) {
    return res.status(400).json({ message: "Notes must be 2000 characters or fewer." });
  }
  const notes = body.notes === undefined
    ? existing.notes
    : body.notes?.trim() || null;

  db.prepare(`
    UPDATE plant_propagation_records
    SET status = ?, outcome_at = ?, notes = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND user_id = ?
  `).run(status, outcomeAt, notes, recordId, req.user.id);
  res.json({ propagation: getRecord(recordId, req.user.id) });
});

router.delete("/:recordId", (req, res) => {
  const recordId = parseId(req.params.recordId);
  if (!recordId) return res.status(400).json({ message: "Invalid propagation record ID." });
  if (!getRecord(recordId, req.user.id)) {
    return res.status(404).json({ message: "Propagation record not found." });
  }
  db.prepare(`
    DELETE FROM plant_propagation_records WHERE id = ? AND user_id = ?
  `).run(recordId, req.user.id);
  res.status(204).end();
});

module.exports = router;
