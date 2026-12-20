const version = "003_chat_lineage";

function up(db) {
  db.exec(`
    CREATE UNIQUE INDEX idx_ai_chat_messages_id_user
      ON ai_chat_messages(id, user_id);

    CREATE TABLE ai_chat_lineage (
      run_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      session_id INTEGER NOT NULL,
      user_message_id INTEGER NOT NULL UNIQUE,
      assistant_message_id INTEGER NOT NULL UNIQUE,
      provider TEXT NOT NULL CHECK (provider = 'google_gemini'),
      model TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      input_references TEXT NOT NULL
        CHECK (json_valid(input_references) AND json_type(input_references) = 'object'),
      input_snapshot TEXT NOT NULL
        CHECK (json_valid(input_snapshot) AND json_type(input_snapshot) = 'object'),
      output_references TEXT NOT NULL
        CHECK (json_valid(output_references) AND json_type(output_references) = 'object'),
      limitations TEXT NOT NULL
        CHECK (json_valid(limitations) AND json_type(limitations) = 'array'),
      replayability TEXT NOT NULL CHECK (replayability = 'traceable_only'),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (session_id, user_id)
        REFERENCES ai_chat_sessions(id, user_id) ON DELETE CASCADE,
      FOREIGN KEY (user_message_id, user_id)
        REFERENCES ai_chat_messages(id, user_id) ON DELETE CASCADE,
      FOREIGN KEY (assistant_message_id, user_id)
        REFERENCES ai_chat_messages(id, user_id) ON DELETE CASCADE
    );

    CREATE INDEX idx_ai_chat_lineage_owner_timeline
      ON ai_chat_lineage(user_id, created_at DESC, run_id DESC);
    CREATE INDEX idx_ai_chat_lineage_session_timeline
      ON ai_chat_lineage(session_id, user_id, created_at DESC, run_id DESC);
  `);
}

module.exports = { version, up };
