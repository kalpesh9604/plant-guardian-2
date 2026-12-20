const migrations = [
  require("./migrations/001_plant_memory"),
  require("./migrations/002_r1_foundations"),
  require("./migrations/003_chat_lineage"),
  require("./migrations/004_propagation_records"),
  require("./migrations/005_soil_samples"),
  require("./migrations/006_care_scenarios")
];

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const applied = [];
  const applyPendingMigrations = db.transaction(() => {
    const hasMigration = db.prepare(`
      SELECT 1 FROM schema_migrations WHERE version = ?
    `);
    const saveMigration = db.prepare(`
      INSERT INTO schema_migrations (version) VALUES (?)
    `);

    for (const migration of migrations) {
      if (hasMigration.get(migration.version)) continue;
      migration.up(db);
      saveMigration.run(migration.version);
      applied.push(migration.version);
    }
  });

  applyPendingMigrations();
  return applied;
}

module.exports = { runMigrations };
