import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";
import VisualGrowthComparison from "./VisualGrowthComparison";
import RelationshipExplorer from "./RelationshipExplorer";
import CareStrategyLab from "./CareStrategyLab";
import BotanicalExplorer from "./BotanicalExplorer";
import CollectionSummary from "./CollectionSummary";
import AdaptiveCareReview from "./AdaptiveCareReview";
import BotanicalReport from "./BotanicalReport";
import BotanicalProfile from "./BotanicalProfile";
import PlacementReview from "./PlacementReview";
import TwinVisualHistory from "./TwinVisualHistory";
import VisionWorkspace from "./VisionWorkspace";
import "./PlantIntelligence.css";

const label = key => key.replace("environment:", "").replace("care:", "Care · ").replaceAll("_", " ");
const display = value => value && typeof value === "object"
  ? `${value.value} ${value.unit}${value.kind ? ` (${value.kind})` : ""}` : String(value ?? "Unknown");

export default function PlantIntelligence({ plants, initialPlantId = "", initialView = "state" }) {
  const [plantId, setPlantId] = useState(String(initialPlantId));
  const [view, setView] = useState(initialView);
  const [snapshot, setSnapshot] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const selected = plantId || String(plants[0]?.id || "");
  const needsData = ["state", "anomalies", "collection"].includes(view) && (Boolean(selected) || view === "collection");
  const requestKey = view === "collection" ? view : `${view}:${selected}`;
  const current = snapshot?.key === requestKey ? snapshot : null;
  const result = current?.result;
  const collection = current?.collection || [];
  const next = current?.next;
  const error = current?.error;
  const loading = (needsData && !current) || loadingMore;

  useEffect(() => {
    if (!needsData) return undefined;
    const controller = new AbortController();
    const endpoint = view === "collection" ? "/intelligence/collection" : `/intelligence/plants/${selected}`;
    apiRequest(endpoint, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setSnapshot(view === "collection" ? { key: requestKey, collection: data.entries, next: data.nextAfter }
        : { key: requestKey, result: data });
    }).catch(err => { if (!controller.signal.aborted) setSnapshot({ key: requestKey, error: err.message }); });
    return () => controller.abort();
  }, [selected, view, needsData, requestKey]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const data = await apiRequest(`/intelligence/collection?after=${next}`);
      setSnapshot(s => s?.key === "collection" ? { ...s, collection: [...s.collection, ...data.entries], next: data.nextAfter } : s);
    } catch (err) { setSnapshot(s => s?.key === "collection" ? { ...s, error: err.message } : s); }
    finally { setLoadingMore(false); }
  }

  return <section className="panel intelligence-workspace">
    <h2>Plant intelligence</h2>
    <p>Explore a state derived from saved evidence. Missing information remains unknown.</p>
    <nav aria-label="Intelligence views" className="intelligence-tabs">
      {[["state", "Digital twin"], ["visual", "Visual growth"], ["vision", "Vision workspace"], ["graph", "Relationship graph"], ["strategy", "Care strategy and simulations"], ["anomalies", "Anomaly investigation"], ["discovery", "Botanical discovery"], ["research", "Research assistant"], ["collection", "Collection intelligence"], ["adaptive", "Adaptive care"], ["resilience", "Resilience"], ["placement", "Environment planning"], ["report", "Reports"]].map(([id, title]) =>
        <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>{title}</button>)}
    </nav>
    {!["collection", "discovery", "research", "vision"].includes(view) && <label>Plant <select value={selected} onChange={event => setPlantId(event.target.value)}>
      {plants.map(plant => <option value={plant.id} key={plant.id}>{plant.name}</option>)}
    </select></label>}
    {loading && <p role="status">Loading recorded evidence…</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && !selected && !["collection", "discovery", "research", "vision"].includes(view) && <p>Add a plant to explore its state.</p>}
    {view === "vision" && <VisionWorkspace plants={plants} />}
    {view === "visual" && selected && <VisualGrowthComparison key={selected} plantId={selected} onOpenVision={() => setView("vision")} />}
    {view === "graph" && selected && <RelationshipExplorer key={selected} plantId={selected} />}
    {view === "strategy" && selected && <CareStrategyLab key={selected} plantId={selected} />}
    {["discovery", "research"].includes(view) && <BotanicalExplorer key={view} mode={view} />}
    {["adaptive", "resilience"].includes(view) && selected && <AdaptiveCareReview key={`${selected}-${view}`} plantId={selected} resilience={view === "resilience"} />}
    {view === "report" && selected && <BotanicalReport key={selected} plantId={selected} />}
    {view === "placement" && selected && <PlacementReview key={selected} plantId={selected} />}
    {view === "state" && result && <>
      <h3>{result.plant.name} · recorded state</h3>
      <BotanicalProfile key={selected} plantId={selected} />
      <div className="intelligence-grid">
        {Object.entries(result.current).map(([key, item]) => <article key={key}>
          <h4>{label(key)}</h4><strong>{display(item.value)}</strong>
          <small>{item.basis} · {item.evidence.at}</small><p>{item.evidence.summary}</p>
        </article>)}
      </div>
      {!Object.keys(result.current).length && <p>No state evidence has been recorded yet.</p>}
      <h3>Changes since the preceding record</h3>
      {result.changes.length ? result.changes.map(change => <p key={change.key}>
        <strong>{label(change.key)}</strong> · {display(change.previous?.value)} → {display(change.current.value)}
      </p>) : <p>No state value changed at the latest record.</p>}
      <h3>Missing information</h3><p>{result.missing.length ? result.missing.map(label).join(" · ") : "All listed fields have recorded values."}</p>
      <TwinVisualHistory key={selected} plantId={selected} onCompare={() => setView("visual")} />
      <p>{result.limitations.join(" ")}</p>
      {result.history.truncated && <p>Only the most recent {result.history.limit} records are included.</p>}
    </>}
    {view === "anomalies" && result && <>
      <h3>Review flags · {result.plant.name}</h3>
      {result.anomalies.length ? result.anomalies.map((flag, index) => <article className="intelligence-flag" key={index}>
        <h4>{flag.title}</h4><p>{flag.reason}</p>
        <ul>{flag.evidence.map(item => <li key={`${item.kind}-${item.id}`}>{item.at} · {item.summary}</li>)}</ul>
      </article>) : <p>No flags in the available history. This does not establish plant health.</p>}
      <p>Flags use recorded reports and heuristic comparisons. They do not establish disease or causation.</p>
    </>}
    {view === "collection" && !loading && <>
      <CollectionSummary />
      <h3>Collection overview</h3>
      {collection.length ? <div className="intelligence-grid">{collection.map(entry => <article key={entry.plant.id}>
        <h4>{entry.plant.name}</h4><p>{entry.anomalies.length} review flags</p>
        <p>Missing fields · {entry.missing.length ? entry.missing.map(label).join(", ") : "None listed"}</p>
        {entry.anomalies.map((flag, index) => <p key={index}>{flag.title}</p>)}
        <button type="button" onClick={() => { setPlantId(String(entry.plant.id)); setView("state"); }}>Explore plant</button>
      </article>)}</div> : <p>No active plants to display.</p>}
      {next && <button type="button" onClick={loadMore}>Load more plants</button>}
    </>}
  </section>;
}
