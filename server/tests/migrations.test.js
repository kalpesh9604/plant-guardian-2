const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Database = require("better-sqlite3");
const { runMigrations } = require("../database/migrate");

test("plant memory migration upgrades existing records once and enforces ownership", () => {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE plants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      species TEXT,
      location TEXT,
      sunlight_preference TEXT,
      watering_interval_days INTEGER DEFAULT 7,
      last_watered_at DATETIME,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE care_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      action_type TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE ai_recommendations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      category TEXT NOT NULL,
      recommendation TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE ai_chat_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      UNIQUE (id, user_id)
    );
    CREATE TABLE ai_chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL
    );
  `);

  const ownerId = db.prepare(`
    INSERT INTO users (name, email, password_hash)
    VALUES ('Owner', 'migration-owner@example.test', 'test-hash')
  `).run().lastInsertRowid;
  const plantId = db.prepare(`
    INSERT INTO plants (user_id, name) VALUES (?, 'Fern')
  `).run(ownerId).lastInsertRowid;
  db.prepare(`
    INSERT INTO care_logs (plant_id, user_id, action_type)
    VALUES (?, ?, 'watering')
  `).run(plantId, ownerId);
  db.prepare(`
    INSERT INTO ai_recommendations (plant_id, user_id, category, recommendation)
    VALUES (?, ?, 'watering', 'Check the soil before watering.')
  `).run(plantId, ownerId);

  assert.deepEqual(runMigrations(db), [
    "001_plant_memory",
    "002_r1_foundations",
    "003_chat_lineage",
    "004_propagation_records",
    "005_soil_samples",
    "006_care_scenarios"
  ]);
  assert.deepEqual(runMigrations(db), []);
  assert.equal(db.prepare("SELECT name FROM plants WHERE id = ?").get(plantId).name, "Fern");
  assert.equal(db.prepare("SELECT status FROM plants WHERE id = ?").get(plantId).status, "active");
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get().count, 6);
  assert.equal(db.prepare(`
    SELECT COUNT(*) AS count FROM sqlite_master
    WHERE type = 'table' AND name IN (
      'user_privacy_consents', 'privacy_consent_history', 'analysis_lineage'
    )
  `).get().count, 3);
  assert.equal(db.prepare(`
    SELECT COUNT(*) AS count FROM sqlite_master
    WHERE type = 'table' AND name = 'ai_chat_lineage'
  `).get().count, 1);
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM care_logs").get().count, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM ai_recommendations").get().count, 1);
  assert.ok(db.prepare("PRAGMA table_info(plant_memory_events)").all().some(column => column.name === "confidence"));

  const otherUserId = db.prepare(`
    INSERT INTO users (name, email, password_hash)
    VALUES ('Other', 'migration-other@example.test', 'test-hash')
  `).run().lastInsertRowid;
  const otherPlantId = db.prepare(`
    INSERT INTO plants (user_id, name) VALUES (?, 'Other fern')
  `).run(otherUserId).lastInsertRowid;
  const childPlantId = db.prepare(`
    INSERT INTO plants (user_id, name) VALUES (?, 'Fern cutting')
  `).run(ownerId).lastInsertRowid;
  const secondChildPlantId = db.prepare(`
    INSERT INTO plants (user_id, name) VALUES (?, 'Second fern cutting')
  `).run(ownerId).lastInsertRowid;
  const soilSampleId = db.prepare(`
    INSERT INTO plant_soil_samples (
      plant_id, user_id, sampled_at, medium, ph_value, ph_basis
    ) VALUES (?, ?, '2026-03-01 10:00:00', 'Potting mix', 6.4, 'measured')
  `).run(plantId, ownerId).lastInsertRowid;
  assert.throws(() => db.prepare(`
    INSERT INTO plant_soil_samples (
      plant_id, user_id, sampled_at, medium
    ) VALUES (?, ?, '2026-03-01 10:00:00', 'Wrong owner')
  `).run(otherPlantId, ownerId), /FOREIGN KEY constraint failed/);
  assert.throws(() => db.prepare(`
    INSERT INTO plant_soil_samples (
      plant_id, user_id, sampled_at, ph_value, ph_basis
    ) VALUES (?, ?, '2026-03-01 10:00:00', 15, 'measured')
  `).run(plantId, ownerId), /CHECK constraint failed/);
  const propagationId = db.prepare(`
    INSERT INTO plant_propagation_records (
      user_id, parent_plant_id, parent_name_snapshot, child_plant_id,
      method, started_at
    ) VALUES (?, ?, 'Fern', ?, 'cutting', '2026-03-01 10:00:00')
  `).run(ownerId, plantId, childPlantId).lastInsertRowid;
  assert.throws(() => db.prepare(`
    INSERT INTO plant_propagation_records (
      user_id, parent_plant_id, child_plant_id, method, started_at
    ) VALUES (?, ?, ?, 'cutting', '2026-03-01 10:00:00')
  `).run(ownerId, otherPlantId, secondChildPlantId), /FOREIGN KEY constraint failed/);
  assert.throws(() => db.prepare(`
    INSERT INTO plant_propagation_records (
      user_id, parent_plant_id, child_plant_id, method, started_at
    ) VALUES (?, ?, ?, 'cutting', '2026-03-01 10:00:00')
  `).run(ownerId, plantId, plantId), /CHECK constraint failed/);
  assert.throws(() => db.prepare(`
    INSERT INTO plant_propagation_records (
      user_id, parent_plant_id, child_plant_id, method, started_at
    ) VALUES (?, ?, ?, 'cutting', '2026-03-01 10:00:00')
  `).run(ownerId, plantId, childPlantId), /UNIQUE constraint failed/);
  const otherEventId = db.prepare(`
    INSERT INTO plant_memory_events (
      plant_id, user_id, record_type, source_type, summary, event_data
    ) VALUES (?, ?, 'observation', 'user_reported', 'Other owner event', '{}')
  `).run(otherPlantId, otherUserId).lastInsertRowid;

  assert.throws(() => db.prepare(`
    INSERT INTO plant_memory_events (
      plant_id, user_id, record_type, source_type, summary, event_data
    ) VALUES (?, ?, 'observation', 'user_reported', 'Leaked', '{}')
  `).run(plantId, otherUserId), /FOREIGN KEY constraint failed/);

  const ownerEventId = db.prepare(`
    INSERT INTO plant_memory_events (
      plant_id, user_id, record_type, source_type, summary, event_data
    ) VALUES (?, ?, 'treatment_performed', 'user_reported', 'Owner treatment', '{}')
  `).run(plantId, ownerId).lastInsertRowid;
  const ownerPhotoId = db.prepare(`
    INSERT INTO plant_photos (
      plant_id, user_id, mime_type, size_bytes, image_data, photo_source
    ) VALUES (?, ?, 'image/png', 8, ?, 'user_upload')
  `).run(plantId, ownerId, Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])).lastInsertRowid;
  db.prepare(`
    INSERT INTO user_privacy_consents (
      user_id, purpose, provider, enabled, disclosure_version
    ) VALUES (?, 'gemini_chat', 'google_gemini', 1, '1')
  `).run(ownerId);
  db.prepare(`
    INSERT INTO privacy_consent_history (
      user_id, purpose, provider, enabled, disclosure_version, data_categories
    ) VALUES (?, 'gemini_chat', 'google_gemini', 1, '1', '[]')
  `).run(ownerId);
  db.prepare(`
    INSERT INTO analysis_lineage (
      run_id, user_id, plant_id, output_event_id, operation, source_type,
      input_references, input_snapshot, output_references, limitations, replayability
    ) VALUES (
      '00000000-0000-4000-8000-000000000001', ?, ?, ?,
      'rule_based_assessment', 'rule_based', '{}', '{}', '{}', '[]', 'deterministic'
    )
  `).run(ownerId, plantId, ownerEventId);

  assert.throws(() => db.prepare(`
    INSERT INTO analysis_lineage (
      run_id, user_id, plant_id, output_event_id, operation, source_type,
      input_references, input_snapshot, output_references, limitations, replayability
    ) VALUES (
      '00000000-0000-4000-8000-000000000002', ?, ?, ?,
      'rule_based_assessment', 'rule_based', '{}', '{}', '{}', '[]', 'deterministic'
    )
  `).run(ownerId, otherPlantId, otherEventId), /FOREIGN KEY constraint failed/);

  assert.throws(() => db.prepare(`
    INSERT INTO plant_memory_events (
      plant_id, user_id, record_type, source_type, summary, event_data, related_event_id
    ) VALUES (?, ?, 'treatment_outcome', 'user_reported', 'Foreign link', '{}', ?)
  `).run(otherPlantId, otherUserId, ownerEventId), /FOREIGN KEY constraint failed/);
  assert.throws(() => db.prepare(`
    INSERT INTO plant_memory_events (
      plant_id, user_id, record_type, source_type, summary, event_data, photo_id
    ) VALUES (?, ?, 'diagnosis', 'ai_generated', 'Foreign photo', '{}', ?)
  `).run(otherPlantId, otherUserId, ownerPhotoId), /FOREIGN KEY constraint failed/);

  db.prepare("DELETE FROM plants WHERE id = ? AND user_id = ?").run(plantId, ownerId);
  const preservedPropagation = db.prepare(`
    SELECT parent_plant_id, parent_name_snapshot, child_plant_id
    FROM plant_propagation_records WHERE id = ?
  `).get(propagationId);
  assert.equal(preservedPropagation.parent_plant_id, null);
  assert.equal(preservedPropagation.parent_name_snapshot, "Fern");
  assert.equal(preservedPropagation.child_plant_id, childPlantId);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM plant_soil_samples WHERE id = ?"
  ).get(soilSampleId).count, 0);

  db.prepare("DELETE FROM users WHERE id = ?").run(ownerId);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM user_privacy_consents WHERE user_id = ?"
  ).get(ownerId).count, 0);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM privacy_consent_history WHERE user_id = ?"
  ).get(ownerId).count, 0);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM analysis_lineage WHERE user_id = ?"
  ).get(ownerId).count, 0);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM plant_propagation_records WHERE user_id = ?"
  ).get(ownerId).count, 0);

  db.close();
});

test("plant memory events and applied migration survive a file-backed SQLite reopen", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "plant-memory-migration-"));
  const databasePath = path.join(directory, "memory.sqlite");
  let db;

  try {
    db = new Database(databasePath);
    db.pragma("foreign_keys = ON");
    db.exec(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL
      );
      CREATE TABLE plants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE TABLE care_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plant_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE ai_recommendations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plant_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE ai_chat_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        UNIQUE (id, user_id)
      );
      CREATE TABLE ai_chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL
      );
    `);
    runMigrations(db);
    const userId = db.prepare(`
      INSERT INTO users (name, email, password_hash)
      VALUES ('Persistent owner', 'persistent@example.test', 'test-hash')
    `).run().lastInsertRowid;
    const plantId = db.prepare(`
      INSERT INTO plants (user_id, name) VALUES (?, 'Persistent fern')
    `).run(userId).lastInsertRowid;
    db.prepare(`
      INSERT INTO plant_memory_events (
        plant_id, user_id, record_type, source_type, summary, event_data
      ) VALUES (?, ?, 'observation', 'user_reported', 'Still present', '{}')
    `).run(plantId, userId);
    db.close();
    db = null;

    db = new Database(databasePath);
    db.pragma("foreign_keys = ON");
    assert.deepEqual(runMigrations(db), []);
    assert.equal(
      db.prepare("SELECT summary FROM plant_memory_events").get().summary,
      "Still present"
    );
    assert.equal(
      db.prepare("SELECT status FROM plants WHERE name = 'Persistent fern'").get().status,
      "active"
    );
    assert.equal(
      db.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get().count,
      6
    );
    assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
    assert.deepEqual(db.pragma("foreign_key_check"), []);
  } finally {
    if (db?.open) db.close();
    for (const suffix of ["", "-wal", "-shm"]) {
      const file = `${databasePath}${suffix}`;
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
    fs.rmdirSync(directory);
  }
});
