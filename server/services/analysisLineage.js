const { randomUUID } = require("node:crypto");

function saveAnalysisLineage(db, lineage) {
  const runId = lineage.runId || randomUUID();
  db.prepare(`
    INSERT INTO analysis_lineage (
      run_id, user_id, plant_id, output_event_id, operation, source_type,
      provider, model, ruleset_version, prompt_version, input_references,
      input_snapshot, output_references, limitations, replayability
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    runId,
    lineage.userId,
    lineage.plantId,
    lineage.outputEventId,
    lineage.operation,
    lineage.sourceType,
    lineage.provider || null,
    lineage.model || null,
    lineage.rulesetVersion || null,
    lineage.promptVersion || null,
    JSON.stringify(lineage.inputReferences),
    JSON.stringify(lineage.inputSnapshot),
    JSON.stringify(lineage.outputReferences),
    JSON.stringify(lineage.limitations),
    lineage.replayability
  );
  return runId;
}

function parseLineage(row) {
  if (!row) return null;
  return {
    ...row,
    input_references: JSON.parse(row.input_references),
    input_snapshot: JSON.parse(row.input_snapshot),
    output_references: JSON.parse(row.output_references),
    limitations: JSON.parse(row.limitations)
  };
}

module.exports = { saveAnalysisLineage, parseLineage };
