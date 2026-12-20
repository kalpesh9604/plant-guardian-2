const test = require("node:test");
const assert = require("node:assert/strict");
const { validatePlacement, evaluatePlacement } = require("../services/placementReview");
const { estimateWorkload } = require("../services/collectionIntelligence");

test("placement compares recorded values and preserves unknowns", () => {
  const input = { locations: [{ name: "Window", light: "bright_indirect", basis: "estimated", window: "east",
    temperature: 22, humidity: null, soil: "" }], temperatureRange: { min: 18, max: 25 }, humidityRange: null };
  const plan = validatePlacement(input);
  const result = evaluatePlacement(plan, "Epipremnum aureum");
  assert.equal(result.locations[0].matches, 2);
  assert.equal(result.locations[0].assessed, 2);
  assert.equal(result.locations[0].checks[2].result, "unknown");
  assert.ok(result.source.url.startsWith("https://"));
  assert.equal(validatePlacement({ ...input, temperatureRange: { min: 25, max: 18 } }), null);
  assert.equal(validatePlacement({ ...input, locations: [{ ...input.locations[0], humidity: 101 }] }), null);
});
test("workload excludes unknown schedules and counts overdue visits once", () => {
  const now = Date.parse("2025-01-08T00:00:00Z");
  const result = estimateWorkload([
    { id: 1, name: "A", last_watered_at: "2025-01-01 00:00:00", watering_interval_days: 3 },
    { id: 2, name: "B", last_watered_at: null, watering_interval_days: 7 }
  ], now);
  assert.equal(result.estimatedVisits, 3);
  assert.equal(result.overduePlants, 1);
  assert.equal(result.unknownPlants, 1);
});
