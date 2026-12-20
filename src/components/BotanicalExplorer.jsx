import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";

const glossary = [
  ["Family", "A taxonomic group containing related genera."],
  ["Genus", "The first part of a two-part scientific species name."],
  ["Epiphyte", "A plant that grows on another plant for support."],
  ["Propagation", "Producing new plants from seeds or plant parts."],
  ["Drainage", "The movement of excess water out of a growing medium."]
];

function Profile({ profile }) {
  return <article className="intelligence-flag"><h4>{profile.species} · {profile.common}</h4>
    <p>Family · {profile.family}</p><p>{profile.habit}</p><p>Light · {profile.light}</p><p>Water · {profile.water}</p>
    {profile.origin && <p>Native region · {profile.origin}</p>}
    {profile.propagation && <p>Propagation · {profile.propagation}</p>}
    {profile.flowering && <p>Flowering · {profile.flowering}</p>}
    {profile.petSafety && <p>Pet safety · {profile.petSafety.summary} <a href={profile.petSafety.url}
      target="_blank" rel="noopener noreferrer">{profile.petSafety.publisher}</a>. Non-toxic listings do not guarantee safe ingestion.</p>}
    <a href={profile.url} target="_blank" rel="noopener noreferrer">{profile.publisher}</a>
    <small>Reference summary · reviewed {profile.reviewedAt}</small>
  </article>;
}
export default function BotanicalExplorer({ mode }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [criterion, setCriterion] = useState("all");
  const [family, setFamily] = useState("all");
  const [compareIds, setCompareIds] = useState([]);
  const [answer, setAnswer] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    if (mode === "discovery") apiRequest("/intelligence/botanical-library", { signal: controller.signal })
      .then(setResult).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [mode]);
  async function search(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      setResult(await apiRequest(`/intelligence/${mode === "discovery" ? "botanical-library" : "research"}?q=${encodeURIComponent(query)}`));
      setFamily("all"); setCriterion("all"); setCompareIds([]);
    }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function askResearch() {
    if (!query.trim()) return;
    setBusy(true); setError(""); setAnswer(null);
    try {
      const consent = await apiRequest("/privacy/consents");
      if (!consent.consents.some(c => c.purpose === "gemini_chat" && c.enabled)) {
        throw new Error("Enable AI Assistant messages in Settings before sending a question to Gemini.");
      }
      const session = await apiRequest("/ai/chat/sessions", { method: "POST", body: JSON.stringify({ plant_id: null }) });
      const response = await apiRequest(`/ai/chat/sessions/${session.session.id}/messages`, { method: "POST",
        body: JSON.stringify({ message: query.trim(), research: true }) });
      setAnswer({ text: response.messages.filter(m => m.role === "assistant").at(-1)?.content, sources: response.researchSources });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const profiles = (result?.profiles || []).filter(p => (criterion === "all" || p.tags.includes(criterion))
    && (family === "all" || p.family === family));
  const characteristics = [...new Set((result?.profiles || []).flatMap(p => p.tags))].sort();
  const families = [...new Set((result?.profiles || []).map(p => p.family))].sort();
  const pair = (result?.profiles || []).filter(p => compareIds.includes(p.species));
  return <section className="intelligence-section"><h3>{mode === "discovery" ? "Botanical discovery" : "Botanical research assistant"}</h3>
    <p>{mode === "discovery" ? "Explore the sourced catalog by family and care characteristics, and compare profiles." : "Retrieve relevant reference summaries and your saved source notes. Results are evidence excerpts, not a generated diagnosis."}</p>
    <form className="intelligence-form" onSubmit={search}><label>{mode === "discovery" ? "Search species, family or care" : "Research question"}
      <input maxLength={200} required={mode !== "discovery"} value={query} onChange={e => setQuery(e.target.value)} /></label>
      <button disabled={busy}>Search sources</button></form>
    {mode === "research" && <><p>Ask Gemini sends your question and matching public reference summaries through the existing AI chat service. A saved conversation is created.</p>
      <button type="button" disabled={busy || !query.trim()} onClick={askResearch}>Ask Gemini with sources</button></>}
    {answer && <article className="intelligence-flag"><h4>AI research response</h4><p style={{ whiteSpace: "pre-wrap" }}>{answer.text}</p>
      {answer.sources.map((s, i) => <p key={s.url}>[S{i + 1}] <a href={s.url} target="_blank" rel="noopener noreferrer">{s.species} · {s.publisher}</a></p>)}
      <small>Generated interpretation. Check the cited summaries and original sources.</small></article>}
    {error && <p role="alert">{error}</p>}
    {result && <><p>{result.limitations}</p>
      {mode === "discovery" && <><nav aria-label="Explore plant families" className="intelligence-tabs">
        {["all", ...new Set([...families, ...(family === "all" ? [] : [family])])].map(f => <button type="button" key={f}
          aria-pressed={family === f} onClick={() => setFamily(f)}>{f === "all" ? "All families" : f}</button>)}
      </nav><label>Documented characteristic<select value={criterion} onChange={e => setCriterion(e.target.value)}>
        {["all", ...new Set([...characteristics, ...(criterion === "all" ? [] : [criterion])])].map(t => <option key={t}>{t}</option>)}
      </select></label><details><summary>Botanical glossary</summary><dl>{glossary.map(([term, definition]) =>
        <div key={term}><dt>{term}</dt><dd>{definition}</dd></div>)}</dl></details></>}
      <div className="intelligence-grid">{profiles.map(p => <div key={p.species}><Profile profile={p} />
        {mode === "discovery" && <label><input type="checkbox" checked={compareIds.includes(p.species)}
          disabled={compareIds.length >= 2 && !compareIds.includes(p.species)} onChange={e => setCompareIds(current => e.target.checked ? [...current, p.species] : current.filter(s => s !== p.species))} /> Compare</label>}
      </div>)}</div>
      {mode === "discovery" && pair.length === 2 && <section><h4>Care comparison</h4><div className="intelligence-grid">
        {pair.map(p => <Profile key={p.species} profile={p} />)}
      </div><p>{pair[0].family === pair[1].family ? "Same documented family." : "Different documented families."} Compare the light and water descriptions before choosing a shared location.</p></section>}
      {!result.profiles.length && !result.notes?.length && <p>No matching sources. Try a species name or a care term.</p>}
      {result.related?.filter(r => r.related.length).map(r => <p key={r.species}>{r.species} · same family as {r.related.join(", ")}</p>)}
      {result.notes?.map(n => <article key={n.id} className="intelligence-flag"><strong>{n.summary}</strong>
        <a href={n.evidence.source.url} target="_blank" rel="noopener noreferrer">{n.evidence.source.title}</a>
        <p>Owner-entered source · {n.evidence.evidenceKind}</p></article>)}
    </>}
  </section>;
}
