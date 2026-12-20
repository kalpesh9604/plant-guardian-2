import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";

export default function CollectionSummary() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiRequest("/intelligence/collection/summary", { signal: controller.signal }).then(setData)
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Loading collection summary…</p>;
  function exportSummary() {
    const blob = new Blob([JSON.stringify({ generatedAt: new Date().toISOString(), ...data }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = "plant-collection-summary.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="intelligence-section"><h3>Collection patterns</h3>
    <p>{data.plantsReviewed} plants reviewed. {data.truncated && "Some history or plants were excluded by the review limits."}</p>
    <button type="button" onClick={exportSummary}>Export collection summary</button>
    {data.diversity && <><h4>Documented diversity</h4>
      <p>{data.diversity.documentedSpecies} species · {data.diversity.documentedFamilies} families · {data.diversity.uncategorized} uncategorized plants</p>
      {data.diversity.families.map(f => <p key={f.family}>{f.family} · {f.plants.map(p => p.name).join(", ")}</p>)}
      {data.diversity.similarSpecies.map(g => <p key={g.species}>Same documented species · {g.species} · {g.plants.map(p => p.name).join(", ")}</p>)}
    </>}
    {data.growthTimeline && <><h4>Recent growth milestones</h4>
      {data.growthTimeline.length ? data.growthTimeline.map((g, i) => <p key={i}>{g.name} · {g.at} · {g.summary}</p>) : <p>No growth milestones recorded.</p>}
    </>}
    {data.achievements && <><h4>Record milestones</h4><p>{data.achievements.length ? data.achievements.join(" · ") : "No record milestones yet."}</p></>}
    <h4>Shared reported symptoms</h4>{data.sharedSymptoms.length ? data.sharedSymptoms.map(s => <p key={s.symptom}>{s.symptom} · {s.plants.map(p => p.name).join(", ")}</p>) : <p>No repeated reports across plants.</p>}
    <h4>Care activity</h4>{data.carePatterns.map(p => <p key={p.type}>{p.type} · {p.records} records across {p.plants} plants</p>)}
    {data.workload && <><h4>Seven-day watering workload</h4>
      <p>{data.workload.estimatedVisits} estimated visits · {data.workload.overduePlants} overdue plants · {data.workload.unknownPlants} unknown schedules</p>
      <p>{data.workload.limitations}</p>
      {data.workload.entries.map(p => <p key={p.id}>{p.name} · {p.visits == null ? "Schedule unknown" : p.visits + " estimated visits"}</p>)}
    </>}
    <h4>Recent screening changes</h4>{data.trends.map(p => <p key={p.plantId}>{p.name} · {p.previous} → {p.current} · {p.evidence[1].at}</p>)}
    <h4>Similar documented light guidance</h4>{data.sharedRequirements.map(r => <p key={r.light}>{r.light} · {r.plants.map(p => p.name).join(", ")}</p>)}
    <p>{data.limitations}</p>
  </section>;
}
