function validatePlant(input = {}) {
  const { name, species, location, sunlight_preference, watering_interval_days, notes } = input;
  const interval = watering_interval_days ?? 7;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 120)
    return "Plant name is required and must be 120 characters or fewer.";
  if (!Number.isInteger(interval) || interval < 1 || interval > 365)
    return "Watering interval must be between 1 and 365 days.";
  if ([[species, 120], [location, 120], [sunlight_preference, 120], [notes, 2000]]
    .some(([value, max]) => value != null && (typeof value !== "string" || value.trim().length > max)))
    return "Plant details must be text within the allowed length.";
  return null;
}
function createPlant(db, userId, input) {
  const result = db.prepare(`INSERT INTO plants(user_id,name,species,location,sunlight_preference,watering_interval_days,notes)
    VALUES (?,?,?,?,?,?,?)`).run(userId, input.name.trim(), input.species || null, input.location || null,
    input.sunlight_preference || null, input.watering_interval_days ?? 7, input.notes || null);
  return db.prepare("SELECT * FROM plants WHERE id = ? AND user_id = ?").get(result.lastInsertRowid, userId);
}
module.exports = { validatePlant, createPlant };
