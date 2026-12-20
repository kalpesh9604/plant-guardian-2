const version = "006_care_scenarios";
function up(db) {
  db.exec(`CREATE TABLE plant_care_scenarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plant_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    plan TEXT NOT NULL CHECK (json_valid(plan) AND json_type(plan) = 'object'),
    assumptions TEXT NOT NULL CHECK (length(assumptions) BETWEEN 1 AND 2000),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (plant_id, user_id) REFERENCES plants(id, user_id) ON DELETE CASCADE
  );
  CREATE INDEX idx_care_scenarios_owner ON plant_care_scenarios(plant_id, user_id, id DESC);`);
}
module.exports = { version, up };
