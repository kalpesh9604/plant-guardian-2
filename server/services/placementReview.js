const { catalog } = require("./botanicalLibrary");
const lightLevels = ["unknown", "low", "indirect", "bright_indirect", "direct"];
const bases = ["user_reported", "measured", "estimated"];
const windows = ["unknown", "north", "south", "east", "west", "other"];
const numberIn = (v, min, max) => v == null || (Number.isFinite(v) && v >= min && v <= max);
function validRange(range, min, max) {
  return range == null || (Number.isFinite(range.min) && Number.isFinite(range.max) &&
    range.min >= min && range.max <= max && range.min <= range.max);
}
function validatePlacement(input) {
  if (!input || !Array.isArray(input.locations) || input.locations.length < 1 || input.locations.length > 4 ||
      !validRange(input.temperatureRange, -20, 60) || !validRange(input.humidityRange, 0, 100)) return null;
  const locations = [];
  for (const l of input.locations) {
    if (!l || typeof l.name !== "string" || !l.name.trim() || l.name.trim().length > 80 ||
        !lightLevels.includes(l.light) || !bases.includes(l.basis) || !windows.includes(l.window) ||
        !numberIn(l.temperature, -20, 60) || !numberIn(l.humidity, 0, 100) ||
        (l.soil != null && (typeof l.soil !== "string" || l.soil.length > 300))) return null;
    locations.push({ name: l.name.trim(), light: l.light, basis: l.basis, window: l.window,
      temperature: l.temperature ?? null, humidity: l.humidity ?? null, soil: l.soil?.trim() || "" });
  }
  const range = r => r ? { min: r.min, max: r.max } : null;
  return { locations, temperatureRange: range(input.temperatureRange), humidityRange: range(input.humidityRange) };
}
function evaluatePlacement(plan, species) {
  const profile = catalog.find(p => p.species.toLowerCase() === species?.trim().toLowerCase());
  return { ...plan, source: profile ? { title: profile.publisher, url: profile.url } : null,
    locations: plan.locations.map(l => {
      const checks = [];
      const add = (label, match, basis) => checks.push({ label, result: match == null ? "unknown" : match ? "match" : "review", basis });
      add("Light", l.light === "unknown" || !profile?.lightCategories?.length ? null :
        profile.lightCategories.includes(l.light), "Catalog guidance");
      for (const [label, value, range] of [["Temperature", l.temperature, plan.temperatureRange], ["Humidity", l.humidity, plan.humidityRange]]) {
        add(label, value == null || !range ? null : value >= range.min && value <= range.max, "Owner-entered range");
      }
      return { ...l, checks, matches: checks.filter(c => c.result === "match").length,
        assessed: checks.filter(c => c.result !== "unknown").length };
    }),
    limitations: "Comparisons use entered values and broad catalog light guidance. Window direction and soil notes are context only. No weather or sensor data is inferred." };
}
module.exports = { lightLevels, bases, windows, validatePlacement, evaluatePlacement };
