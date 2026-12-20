const { randomUUID } = require("node:crypto");
const { saveAnalysisLineage } = require("./analysisLineage");

function savePhoto(db, { plantId, userId, mimeType, imageData, photoSource }) {
  const result = db.prepare(`
    INSERT INTO plant_photos (
      plant_id, user_id, mime_type, size_bytes, image_data, photo_source
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    plantId,
    userId,
    mimeType,
    imageData.length,
    imageData,
    photoSource
  );

  return Number(result.lastInsertRowid);
}

function saveEvent(db, {
  plantId,
  userId,
  recordType,
  sourceType,
  summary,
  eventData,
  confidence = null,
  relatedEventId = null,
  photoId = null,
  occurredAt = new Date().toISOString().replace("T", " ").replace("Z", "")
}) {
  const result = db.prepare(`
    INSERT INTO plant_memory_events (
      plant_id, user_id, record_type, source_type, summary, event_data,
      confidence, related_event_id, photo_id, occurred_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    plantId,
    userId,
    recordType,
    sourceType,
    summary,
    JSON.stringify(eventData),
    confidence,
    relatedEventId,
    photoId,
    occurredAt
  );

  return Number(result.lastInsertRowid);
}

function savePhotoAndEvent(db, photo, event, lineage = null) {
  return db.transaction(() => {
    const photoId = savePhoto(db, photo);
    const eventId = saveEvent(db, { ...event, photoId });
    const lineageRunId = lineage
      ? saveAnalysisLineage(db, {
        ...lineage,
        runId: lineage.runId || randomUUID(),
        outputEventId: eventId,
        outputReferences: {
          ...lineage.outputReferences,
          memoryEventId: eventId,
          photoId
        }
      })
      : null;
    return { photoId, eventId, lineageRunId };
  })();
}

module.exports = { savePhoto, saveEvent, savePhotoAndEvent };
