const test = require("node:test");
const assert = require("node:assert/strict");

process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "test-only-secret-that-is-at-least-thirty-two-bytes";

const express = require("express");
const jwt = require("jsonwebtoken");
const db = require("../database/db");
require("../database/schema");

const app = express();
app.use(express.json());
app.use("/api/auth", require("../routes/auth"));
app.use("/api/plants", require("../routes/plants"));
app.use("/api/care", require("../routes/care"));
app.use("/api/reminders", require("../routes/reminders"));
app.use("/api/ai", require("../routes/ai"));
app.use("/api/lineage", require("../routes/lineage"));
app.use("/api/dashboard", require("../routes/dashboard"));

test("authenticated plant-care workflows remain scoped to each account", async t => {
  const server = await new Promise(resolve => {
    const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });

  const register = await fetch(`${baseUrl}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Test Owner",
      email: "api-owner@example.test",
      password: "valid-test-password"
    })
  });
  assert.equal(register.status, 201);

  const duplicate = await fetch(`${baseUrl}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Test Owner",
      email: "api-owner@example.test",
      password: "valid-test-password"
    })
  });
  assert.equal(duplicate.status, 409);

  const login = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "api-owner@example.test",
      password: "valid-test-password"
    })
  });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  const ownerHeaders = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };

  const unauthorized = await fetch(`${baseUrl}/plants`);
  assert.equal(unauthorized.status, 401);

  const invalidPlant = await fetch(`${baseUrl}/plants`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ name: "Fern", watering_interval_days: 0 })
  });
  assert.equal(invalidPlant.status, 400);

  const createPlant = await fetch(`${baseUrl}/plants`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      name: "Fern",
      species: "Boston fern",
      watering_interval_days: 5
    })
  });
  assert.equal(createPlant.status, 201);
  const { plant } = await createPlant.json();

  const otherUserId = db.prepare(`
    INSERT INTO users (name, email, password_hash)
    VALUES ('Other user', 'api-other@example.test', 'test-hash')
  `).run().lastInsertRowid;
  const otherToken = jwt.sign(
    { id: otherUserId, email: "api-other@example.test" },
    process.env.JWT_SECRET
  );
  const foreignPlant = await fetch(`${baseUrl}/plants/${plant.id}`, {
    headers: { Authorization: `Bearer ${otherToken}` }
  });
  assert.equal(foreignPlant.status, 404);

  const updatePlant = await fetch(`${baseUrl}/plants/${plant.id}`, {
    method: "PUT",
    headers: ownerHeaders,
    body: JSON.stringify({ name: "Indoor fern" })
  });
  assert.equal((await updatePlant.json()).plant.name, "Indoor fern");

  const addCareRecord = await fetch(`${baseUrl}/care/${plant.id}`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ action_type: "watering", notes: "Test watering" })
  });
  assert.equal(addCareRecord.status, 201);

  const createReminder = await fetch(`${baseUrl}/reminders`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({
      plant_id: plant.id,
      reminder_type: "watering",
      due_at: "2027-01-01T10:00:00.000Z"
    })
  });
  assert.equal(createReminder.status, 201);
  const { reminder } = await createReminder.json();

  const completeReminder = await fetch(
    `${baseUrl}/reminders/${reminder.id}/complete`,
    { method: "PATCH", headers: ownerHeaders }
  );
  assert.equal(completeReminder.status, 200);

  const analysis = await fetch(`${baseUrl}/ai/${plant.id}/analyze`, {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify({ symptoms: ["yellow leaves"] })
  });
  assert.equal(analysis.status, 200);
  const analysisResult = await analysis.json();
  assert.ok(analysisResult.analysis.recommendations.length > 0);

  const recordCountBeforeReplay = db.prepare(
    "SELECT COUNT(*) AS count FROM plant_memory_events WHERE plant_id = ?"
  ).get(plant.id).count;
  const replayResponse = await fetch(
    `${baseUrl}/lineage/${analysisResult.lineageRunId}/replay`,
    { method: "POST", headers: ownerHeaders }
  );
  assert.equal(replayResponse.status, 200);
  const replay = await replayResponse.json();
  assert.equal(replay.reproduced, true);
  assert.deepEqual(replay.replayed, replay.original);
  assert.equal(db.prepare(
    "SELECT COUNT(*) AS count FROM plant_memory_events WHERE plant_id = ?"
  ).get(plant.id).count, recordCountBeforeReplay);
  const foreignReplay = await fetch(
    `${baseUrl}/lineage/${analysisResult.lineageRunId}/replay`,
    { method: "POST", headers: { Authorization: `Bearer ${otherToken}` } }
  );
  assert.equal(foreignReplay.status, 404);

  const dashboard = await fetch(`${baseUrl}/dashboard/stats`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const { stats } = await dashboard.json();
  assert.equal(stats.totalPlants, 1);
  assert.equal(stats.totalWaterings, 1);
  assert.equal(stats.completedReminders, 1);

  const deletePlant = await fetch(`${baseUrl}/plants/${plant.id}`, {
    method: "DELETE",
    headers: ownerHeaders
  });
  assert.equal(deletePlant.status, 200);
});
