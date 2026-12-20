const version = "001_plant_memory";

function up(db) {
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_plants_id_user_id
      ON plants(id, user_id);

    ALTER TABLE plants
      ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
      CHECK (status IN ('active', 'archived'));

    CREATE TABLE plant_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      mime_type TEXT NOT NULL
        CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
      size_bytes INTEGER NOT NULL
        CHECK (size_bytes BETWEEN 1 AND 5242880),
      image_data BLOB NOT NULL,
      photo_source TEXT NOT NULL
        CHECK (photo_source IN ('user_upload', 'ai_analysis')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (id, plant_id, user_id),
      FOREIGN KEY (plant_id, user_id)
        REFERENCES plants(id, user_id) ON DELETE CASCADE
    );

    CREATE TABLE plant_memory_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      record_type TEXT NOT NULL CHECK (record_type IN (
        'observation',
        'growth_milestone',
        'environmental_observation',
        'health_assessment',
        'diagnosis',
        'care_recommendation',
        'treatment_recommendation',
        'treatment_performed',
        'treatment_outcome'
      )),
      source_type TEXT NOT NULL CHECK (source_type IN (
        'user_reported',
        'ai_generated',
        'rule_based',
        'verified_external',
        'prediction'
      )),
      summary TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 500),
      event_data TEXT NOT NULL
        CHECK (json_valid(event_data) AND json_type(event_data) = 'object'),
      confidence REAL
        CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
      related_event_id INTEGER,
      photo_id INTEGER,
      occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (id, plant_id, user_id),
      FOREIGN KEY (plant_id, user_id)
        REFERENCES plants(id, user_id) ON DELETE CASCADE,
      FOREIGN KEY (related_event_id, plant_id, user_id)
        REFERENCES plant_memory_events(id, plant_id, user_id) ON DELETE CASCADE,
      FOREIGN KEY (photo_id, plant_id, user_id)
        REFERENCES plant_photos(id, plant_id, user_id) ON DELETE CASCADE
    );

    CREATE INDEX idx_plant_photos_owner_timeline
      ON plant_photos(plant_id, user_id, created_at DESC, id DESC);
    CREATE INDEX idx_plant_memory_owner_timeline
      ON plant_memory_events(plant_id, user_id, occurred_at DESC, id DESC);
    CREATE INDEX idx_plant_memory_owner_type
      ON plant_memory_events(plant_id, user_id, record_type, occurred_at DESC, id DESC);
    CREATE INDEX idx_plant_memory_related_event
      ON plant_memory_events(related_event_id);
    CREATE INDEX idx_care_logs_owner_timeline
      ON care_logs(plant_id, user_id, created_at DESC, id DESC);
    CREATE INDEX idx_ai_recommendations_owner_timeline
      ON ai_recommendations(plant_id, user_id, created_at DESC, id DESC);
    CREATE INDEX idx_plants_owner_created
      ON plants(user_id, created_at DESC, id DESC);
  `);
}

module.exports = { version, up };
