const version = "005_soil_samples";

function up(db) {
  db.exec(`
    CREATE TABLE plant_soil_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      sampled_at DATETIME NOT NULL,
      source_type TEXT NOT NULL DEFAULT 'user_reported'
        CHECK (source_type = 'user_reported'),
      medium TEXT CHECK (medium IS NULL OR length(medium) <= 120),
      texture TEXT CHECK (texture IS NULL OR length(texture) <= 120),
      drainage TEXT CHECK (drainage IS NULL OR length(drainage) <= 500),
      ph_value REAL CHECK (ph_value IS NULL OR ph_value BETWEEN 0 AND 14),
      ph_basis TEXT CHECK (ph_basis IS NULL OR ph_basis IN ('measured', 'estimated')),
      ph_method TEXT CHECK (ph_method IS NULL OR length(ph_method) <= 120),
      notes TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CHECK (
        (ph_value IS NULL AND ph_basis IS NULL AND ph_method IS NULL) OR
        (ph_value IS NOT NULL AND ph_basis IS NOT NULL)
      ),
      CHECK (
        medium IS NOT NULL OR texture IS NOT NULL OR drainage IS NOT NULL OR
        ph_value IS NOT NULL OR notes IS NOT NULL
      ),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (plant_id, user_id)
        REFERENCES plants(id, user_id) ON DELETE CASCADE
    );

    CREATE INDEX idx_plant_soil_samples_timeline
      ON plant_soil_samples(plant_id, user_id, sampled_at DESC, id DESC);
  `);
}

module.exports = { version, up };
