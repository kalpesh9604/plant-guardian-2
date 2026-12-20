const test = require("node:test");
const assert = require("node:assert/strict");
const { catalog, findProfiles } = require("../services/botanicalLibrary");
const { makeDraft } = require("../services/botanicalOnboarding");

test("expanded catalog retains reference and pet safety provenance", () => {
  assert.ok(catalog.length >= 12);
  assert.equal(new Set(catalog.map(p => p.species)).size, catalog.length);
  for (const p of catalog) assert.equal(new URL(p.url).hostname, "plants.ces.ncsu.edu");
  const jade = findProfiles("Crassula ovata").find(p => p.species === "Crassula ovata");
  assert.equal(new URL(jade.petSafety.url).hostname, "www.aspca.org");
  const draft = makeDraft("Jade plant");
  assert.equal(draft.provenance.toxicity, "catalog");
  assert.equal(draft.fieldSources.toxicity.url, jade.petSafety.url);
  const unsupported = makeDraft("Unknown", { values: { toxicity: "Safe" }, alternatives: [] });
  assert.equal(unsupported.values.toxicity, "");
  assert.deepEqual(unsupported.fieldSources, {});
});
