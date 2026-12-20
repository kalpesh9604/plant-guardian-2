import { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../services/api";

const types = ["species", "symptom", "disease", "pest", "nutrient", "environment", "treatment", "care", "outcome", "unknown"];
const relations = ["associated_with", "supports", "contradicts", "followed_by", "treatment_for"];
const empty = { fromType: "symptom", fromName: "", toType: "unknown", toName: "", relation: "associated_with", title: "", url: "" };

export default function RelationshipExplorer({ plantId }) {
  const [graph, setGraph] = useState(null);
  const [selected, setSelected] = useState("");
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`/intelligence/plants/${plantId}/graph`, { signal: controller.signal })
      .then(setGraph).catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [plantId, revision]);
  const positions = useMemo(() => new Map((graph?.nodes || []).slice(0, 32).map((node, i, list) => {
    const angle = 2 * Math.PI * i / list.length;
    return [node.id, { x: 300 + 225 * Math.cos(angle), y: 230 + 180 * Math.sin(angle) }];
  })), [graph]);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await apiRequest(`/intelligence/plants/${plantId}/graph`, { method: "POST", body: JSON.stringify({
        from: { type: form.fromType, name: form.fromName }, to: { type: form.toType, name: form.toName },
        relation: form.relation, citation: { title: form.title, url: form.url }
      }) });
      setForm(empty); setSelected(""); setRevision(value => value + 1);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const names = new Map((graph?.nodes || []).map(n => [n.id, n.name]));
  const field = key => ({ value: form[key], onChange: e => setForm(current => ({ ...current, [key]: e.target.value })) });
  return <section className="intelligence-section">
    <h3>Relationship explorer</h3>
    <p>Explore recorded suggestions and source-linked relationships. Select a node to inspect its evidence.</p>
    {error && <p role="alert">{error}</p>}
    {!graph && !error && <p role="status">Loading relationships…</p>}
    {graph && <>
      {positions.size > 0 && <svg viewBox="0 0 600 460" className="intelligence-graph" aria-hidden="true">
        {graph.edges.map((edge, i) => {
          const a = positions.get(edge.from), b = positions.get(edge.to);
          return a && b ? <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={edge.relation === "contradicts" ? "#d65d51" : "#8195a8"} strokeWidth="1.5" /> : null;
        })}
        {graph.nodes.slice(0, 32).map(node => { const p = positions.get(node.id); return <g key={node.id}>
          <circle cx={p.x} cy={p.y} r="7" fill={node.id === selected ? "#d99938" : "#568bc5"} />
          <text x={p.x} y={p.y - 11} textAnchor="middle" fontSize="11" fill="currentColor">{node.name.slice(0, 20)}</text>
        </g>; })}
      </svg>}
      <label>Inspect node<select value={selected} onChange={e => setSelected(e.target.value)}>
        <option value="">All relationships</option>{graph.nodes.map(n => <option key={n.id} value={n.id}>{n.type} · {n.name}</option>)}
      </select></label>
      <div className="intelligence-relations">{graph.edges.filter(e => !selected || e.from === selected || e.to === selected).map((edge, i) =>
        <article key={i}><strong>{names.get(edge.from)} · {edge.relation.replaceAll("_", " ")} · {names.get(edge.to)}</strong>
          <small>{edge.source} · {edge.evidence.at}</small><p>{edge.evidence.summary}</p>
          {edge.citation && <a href={edge.citation.url} target="_blank" rel="noopener noreferrer">{edge.citation.title} · user-entered source</a>}
        </article>)}
      </div>
      {!graph.edges.length && <p>No recorded relationships yet.</p>}
      {(graph.truncated || graph.historyTruncated || graph.nodes.length > 32) && <p>The diagram or history is limited. The relationship list shows the available edges.</p>}
      <p>{graph.limitations.join(" ")}</p>
    </>}
    <details><summary>Add a source-linked relationship</summary>
      <form className="intelligence-form" onSubmit={submit}>
        {[["fromType", "fromName", "From"], ["toType", "toName", "To"]].map(([type, name, title]) => <fieldset key={type}>
          <legend>{title}</legend><label>Type<select {...field(type)}>{types.map(t => <option key={t}>{t}</option>)}</select></label>
          <label>Name<input required maxLength={160} {...field(name)} /></label>
        </fieldset>)}
        <label>Relationship<select {...field("relation")}>{relations.map(r => <option key={r}>{r}</option>)}</select></label>
        <label>Source title<input required maxLength={240} {...field("title")} /></label>
        <label>HTTPS source URL<input required type="url" maxLength={2048} {...field("url")} /></label>
        <button disabled={busy}>Save unverified relationship</button>
      </form>
    </details>
  </section>;
}
