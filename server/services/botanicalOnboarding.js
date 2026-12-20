const { catalog } = require("./botanicalLibrary");
const fields = ["species", "commonName", "classification", "family", "category", "suitability", "climate",
  "habitat", "temperature", "humidity", "light", "watering", "soil", "fertilizer", "growth", "toxicity"];
const normalize = value => String(value || "").trim().toLowerCase();
function catalogMatch(name) {
  const q = normalize(name);
  if (!q) return null;
  return catalog.find(p => normalize(p.species) === q || normalize(p.common) === q ||
    normalize(p.common).endsWith(" " + q)) || null;
}
function sourcedFields(profile) {
  if (!profile) return {};
  return { species: profile.species, commonName: profile.common, family: profile.family,
    light: profile.light, watering: profile.water, growth: profile.habit, toxicity: profile.petSafety?.summary };
}
function parseIdentification(text) {
  if (typeof text !== "string" || text.length > 12000) throw new Error("Invalid identification");
  const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
  const data = JSON.parse(cleaned);
  if (!data || Array.isArray(data) || !data.fields || Array.isArray(data.fields) || typeof data.fields !== "object" ||
      !fields.every(key => data.fields[key] == null || (typeof data.fields[key] === "string" && data.fields[key].length <= 300)) ||
      !(data.confidence == null || (Number.isFinite(data.confidence) && data.confidence >= 0 && data.confidence <= 1)) ||
      typeof data.evidence !== "string" || data.evidence.length > 500 ||
      !Array.isArray(data.alternatives) || data.alternatives.length > 3 ||
      !data.alternatives.every(a => a && typeof a.species === "string" && a.species.length <= 120 &&
        typeof a.reason === "string" && a.reason.length <= 250)) throw new Error("Invalid identification");
  return { values: Object.fromEntries(fields.map(key => [key, data.fields[key]?.trim() || ""])),
    confidence: data.confidence ?? null, evidence: data.evidence.trim(),
    alternatives: data.alternatives.map(({ species, reason }) => ({ species, reason })) };
}
function makeDraft(name, ai = null) {
  const match = catalogMatch(ai?.values.species || name);
  const sourced = sourcedFields(match);
  const values = Object.fromEntries(fields.map(key => [key, sourced[key] || ai?.values[key] || ""]));
  // AI safety suggestions are never retained without a catalog reference.
  values.toxicity = sourced.toxicity || "";
  const provenance = Object.fromEntries(fields.map(key => [key, sourced[key] ? "catalog" :
    values[key] ? "ai_suggestion" : "unknown"]));
  return { values, provenance, fieldSources: match?.petSafety ? { toxicity: {
    title: match.petSafety.publisher, url: match.petSafety.url } } : {}, confidence: ai?.confidence ?? null, evidence: ai?.evidence || "",
    alternatives: ai?.alternatives || [], source: match ? { title: match.publisher, url: match.url } : null };
}
module.exports = { fields, catalogMatch, parseIdentification, makeDraft };
