const version = "004_propagation_records";

function up(db) {
  db.exec(`
    CREATE TABLE plant_propagation_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      parent_plant_id INTEGER,
      parent_name_snapshot TEXT,
      child_plant_id INTEGER NOT NULL,
      method TEXT NOT NULL CHECK (method IN (
        'seed', 'cutting', 'division', 'air_layering', 'offset', 'grafting',
        'tissue_culture', 'other'
      )),
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN (
        'in_progress', 'survived', 'failed', 'unknown'
      )),
      started_at DATETIME NOT NULL,
      outcome_at DATETIME,
      notes TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (child_plant_id, user_id),
      CHECK (parent_plant_id IS NULL OR parent_plant_id <> child_plant_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (child_plant_id, user_id)
        REFERENCES plants(id, user_id) ON DELETE CASCADE,
      FOREIGN KEY (parent_plant_id, user_id)
        REFERENCES plants(id, user_id) ON DELETE RESTRICT
    );

    CREATE INDEX idx_plant_propagation_owner_started
      ON plant_propagation_records(user_id, started_at DESC, id DESC);
    CREATE INDEX idx_plant_propagation_parent
      ON plant_propagation_records(parent_plant_id, user_id, started_at DESC, id DESC);
    CREATE INDEX idx_plant_propagation_child
      ON plant_propagation_records(child_plant_id, user_id, started_at DESC, id DESC);

    CREATE TRIGGER preserve_propagation_parent_on_plant_delete
    BEFORE DELETE ON plants
    BEGIN
      UPDATE plant_propagation_records
      SET parent_name_snapshot = COALESCE(
            parent_name_snapshot,
            (SELECT name FROM plants WHERE id = OLD.id AND user_id = OLD.user_id)
          ),
          parent_plant_id = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE parent_plant_id = OLD.id AND user_id = OLD.user_id;
    END;
  `);
}

module.exports = { version, up };
