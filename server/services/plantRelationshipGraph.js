const { reference } = require("./plantIntelligence");

const nodeTypes = ["species", "symptom", "disease", "pest", "nutrient", "environment", "treatment", "care", "outcome", "unknown"];
const relations = ["associated_with", "supports", "contradicts", "followed_by", "treatment_for"];

function buildRelationshipGraph(plant, records) {
  const nodes = new Map(), edges = [];
  let truncated = false;
  function node(type, name) {
    if (!nodeTypes.includes(type) || typeof name !== "string" || !name.trim()) return null;
    const id = `${type}:${name.trim().toLowerCase()}`;
    if (!nodes.has(id) && nodes.size >= 250) { truncated = true; return null; }
    if (!nodes.has(id)) nodes.set(id, { id, type, name: name.trim() });
    return id;
  }
  function edge(from, to, relation, evidence, source, citation = null) {
    if (edges.length >= 500) { truncated = true; return; }
    if (from && to && from !== to) edges.push({ from, to, relation, evidence, source, citation });
  }
  const species = node("species", plant.species);
  const byId = new Map(records.filter(r => r.kind === "memory").map(r => [r.id, r]));
  for (const row of records) {
    const data = row.data;
    if (data.graphLink) {
      const link = data.graphLink;
      edge(node(link.from.type, link.from.name), node(link.to.type, link.to.name), link.relation,
        reference(row), "user_entered_unverified", link.citation);
    }
    if (row.type === "diagnosis" && row.source === "ai_generated") {
      const symptoms = (data.userReportedSymptoms || []).slice(0, 20);
      const causes = (data.analysis?.possibleCauses || []).slice(0, 8);
      for (const cause of causes) {
        const type = ({ disease: "disease", pest: "pest", nutrient: "nutrient", care: "care", environmental: "environment" })[cause.category] || "unknown";
        const causeId = node(type, cause.name);
        edge(species, causeId, "suggested_for_recorded_plant", reference(row), "ai_generated");
        for (const symptom of symptoms) edge(node("symptom", symptom), causeId, "co_recorded_with", reference(row), "ai_generated");
      }
    }
    if (row.type === "treatment_outcome" && row.relatedId) {
      const treatment = byId.get(row.relatedId);
      if (treatment?.type === "treatment_performed") edge(node("treatment", treatment.summary),
        node("outcome", data.outcome), "followed_by", reference(row), "user_reported");
    }
  }
  return { nodes: [...nodes.values()], edges, truncated, limitations: [
    "Co-recording and sequence do not establish causation.",
    "AI suggestions and user-entered citations are unverified. Review sources before acting."
  ] };
}

module.exports = { buildRelationshipGraph, nodeTypes, relations };
