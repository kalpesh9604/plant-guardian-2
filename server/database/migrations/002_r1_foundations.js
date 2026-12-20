const version = "002_r1_foundations";

function up(db) {
  db.exec(`
    CREATE TABLE user_privacy_consents (
      user_id INTEGER NOT NULL,
      purpose TEXT NOT NULL
        CHECK (purpose IN ('gemini_chat', 'gemini_image')),
      provider TEXT NOT NULL CHECK (provider = 'google_gemini'),
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      disclosure_version TEXT NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, purpose),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE privacy_consent_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      purpose TEXT NOT NULL
        CHECK (purpose IN ('gemini_chat', 'gemini_image')),
      provider TEXT NOT NULL CHECK (provider = 'google_gemini'),
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      disclosure_version TEXT NOT NULL,
      data_categories TEXT NOT NULL
        CHECK (json_valid(data_categories) AND json_type(data_categories) = 'array'),
      recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX idx_privacy_consent_history_owner
      ON privacy_consent_history(user_id, recorded_at DESC, id DESC);

    CREATE TABLE analysis_lineage (
      run_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      plant_id INTEGER NOT NULL,
      output_event_id INTEGER NOT NULL UNIQUE,
      operation TEXT NOT NULL
        CHECK (operation IN ('rule_based_assessment', 'ai_plant_doctor')),
      source_type TEXT NOT NULL
        CHECK (source_type IN ('rule_based', 'ai_generated')),
      provider TEXT,
      model TEXT,
      ruleset_version TEXT,
      prompt_version TEXT,
      input_references TEXT NOT NULL
        CHECK (json_valid(input_references) AND json_type(input_references) = 'object'),
      input_snapshot TEXT NOT NULL
        CHECK (json_valid(input_snapshot) AND json_type(input_snapshot) = 'object'),
      output_references TEXT NOT NULL
        CHECK (json_valid(output_references) AND json_type(output_references) = 'object'),
      limitations TEXT NOT NULL
        CHECK (json_valid(limitations) AND json_type(limitations) = 'array'),
      replayability TEXT NOT NULL
        CHECK (replayability IN ('deterministic', 'traceable_only')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (run_id, user_id, plant_id),
      FOREIGN KEY (plant_id, user_id)
        REFERENCES plants(id, user_id) ON DELETE CASCADE,
      FOREIGN KEY (output_event_id, plant_id, user_id)
        REFERENCES plant_memory_events(id, plant_id, user_id) ON DELETE CASCADE
    );

    CREATE INDEX idx_analysis_lineage_owner_timeline
      ON analysis_lineage(user_id, created_at DESC, run_id DESC);
    CREATE INDEX idx_analysis_lineage_plant_timeline
      ON analysis_lineage(plant_id, user_id, created_at DESC, run_id DESC);
  `);
}

module.exports = { version, up };
