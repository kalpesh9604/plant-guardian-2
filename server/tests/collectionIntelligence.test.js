const test = require("node:test");
const assert = require("node:assert/strict");
process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
const db = require("../database/db");
require("../database/schema");
const { saveEvent } = require("../services/plantMemory");
const { summarizeCollection } = require("../services/collectionIntelligence");

test("collection diversity and growth milestones use only owned saved records", () => {
  const user = name => Number(db.prepare("INSERT INTO users(name,email,password_hash) VALUES (?,?, 'x')")
    .run(name, name + "@example.test").lastInsertRowid);
  const owner = user("owner"), other = user("other");
  const plant = (id, name, species) => Number(db.prepare("INSERT INTO plants(user_id,name,species) VALUES (?,?,?)")
    .run(id, name, species).lastInsertRowid);
  const first = plant(owner, "First", "Aloe vera");
  plant(owner, "Second", "Aloe vera"); plant(owner, "Unknown", null);
  const foreign = plant(other, "Private", "Crassula ovata");
  for (const [plantId, userId] of [[first, owner], [foreign, other]]) {
    saveEvent(db, { plantId, userId, recordType: "growth_milestone", sourceType: "user_reported",
      summary: "New leaf", eventData: {} });
  }
  const result = summarizeCollection(db, owner);
  assert.equal(result.diversity.documentedSpecies, 1);
  assert.equal(result.diversity.documentedFamilies, 1);
  assert.equal(result.diversity.uncategorized, 1);
  assert.equal(result.diversity.similarSpecies[0].plants.length, 2);
  assert.deepEqual(result.growthTimeline.map(g => g.plantId), [first]);
  assert.ok(result.achievements.includes("Growth milestone recorded"));
});
