import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";

const lights = ["unspecified", "low", "indirect", "bright_indirect", "direct"];
const newPlan = name => ({ name, wateringDays: 7, light: "unspecified", soil: "", nutrients: "" });
export default function CareStrategyLab({ plantId }) {
  const [plans, setPlans] = useState([newPlan("Plan A"), newPlan("Plan B")]);
  const [preferences, setPreferences] = useState({ maxWateringsPerWeek: 2, preferredWateringDays: 7, preferredLight: "unspecified" });
  const [assumptions, setAssumptions] = useState(["", ""]);
  const [ranked, setRanked] = useState(null);
  const [saved, setSaved] = useState([]);
  const [observations, setObservations] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`/intelligence/plants/${plantId}/scenarios`, { signal: controller.signal }).then(r => setSaved(r.scenarios))
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [plantId, revision]);
  function changePlan(i, key, value) {
    setPlans(current => current.map((p, index) => index === i ? { ...p, [key]: value } : p));
    setRanked(null);
  }
  async function compare(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const r = await apiRequest(`/intelligence/plants/${plantId}/compare-plans`, { method: "POST", body: JSON.stringify({ plans, preferences }) });
      setRanked(r);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function save(i) {
    setBusy(true); setError("");
    try {
      await apiRequest(`/intelligence/plants/${plantId}/scenarios`, { method: "POST", body: JSON.stringify({ plan: plans[i], assumptions: assumptions[i] }) });
      setRevision(v => v + 1);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function later(id) {
    setError("");
    try { setObservations({ id, ...await apiRequest(`/intelligence/plants/${plantId}/scenarios/${id}/observations`) }); }
    catch (e) { setError(e.message); }
  }
  const lightOptions = lights.map(l => <option key={l} value={l}>{l.replaceAll("_", " ")}</option>);
  return <section className="intelligence-section">
    <h3>Care strategy and what-if lab</h3>
    <p>Compare hypothetical plans against your own time and care preferences. Rankings describe logistical fit. Health outcomes remain unknown.</p>
    {error && <p role="alert">{error}</p>}
    <form className="intelligence-form" onSubmit={compare}>
      <div className="intelligence-grid">{plans.map((plan, i) => <fieldset key={i} className="intelligence-form">
        <legend>Alternative {i + 1}</legend>
        <label>Name<input required maxLength={120} value={plan.name} onChange={e => changePlan(i, "name", e.target.value)} /></label>
        <label>Days between watering<input type="number" required min="1" max="60" value={plan.wateringDays} onChange={e => changePlan(i, "wateringDays", Number(e.target.value))} /></label>
        <label>Light exposure<select value={plan.light} onChange={e => changePlan(i, "light", e.target.value)}>{lightOptions}</select></label>
        <label>Soil assumption<input maxLength={500} value={plan.soil} onChange={e => changePlan(i, "soil", e.target.value)} /></label>
        <label>Nutrient assumption<input maxLength={500} value={plan.nutrients} onChange={e => changePlan(i, "nutrients", e.target.value)} /></label>
        <label>Scenario assumptions<textarea maxLength={2000} value={assumptions[i]} onChange={e => setAssumptions(current => current.map((a, j) => j === i ? e.target.value : a))} /></label>
        <button type="button" disabled={busy || !assumptions[i].trim()} onClick={() => save(i)}>Save hypothetical scenario</button>
      </fieldset>)}</div>
      <fieldset className="intelligence-form"><legend>Your constraints</legend>
        <label>Maximum watering visits per week<input type="number" required min="0" max="14" step="0.01" value={preferences.maxWateringsPerWeek} onChange={e => { setPreferences({ ...preferences, maxWateringsPerWeek: Number(e.target.value) }); setRanked(null); }} /></label>
        <label>Preferred interval in days<input type="number" required min="1" max="60" value={preferences.preferredWateringDays} onChange={e => { setPreferences({ ...preferences, preferredWateringDays: Number(e.target.value) }); setRanked(null); }} /></label>
        <label>Preferred light<select value={preferences.preferredLight} onChange={e => { setPreferences({ ...preferences, preferredLight: e.target.value }); setRanked(null); }}>{lightOptions}</select></label>
      </fieldset>
      <button disabled={busy}>Compare alternatives</button>
    </form>
    {ranked && <><h4>Ranked by budget, catalog light guidance, preference and interval</h4>
      {ranked.profile && <p>{ranked.profile.species} · {ranked.profile.light} <a href={ranked.profile.url} target="_blank" rel="noopener noreferrer">Source</a></p>}
      {ranked.ranked.map((r, i) => <article key={i}>
      <strong>{i + 1}. {r.plan.name}</strong><ul>{r.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
    </article>)}<p>{ranked.limitations}</p></>}
    {ranked?.context && <section><h4>Recorded care context</h4>
      <p>Review these records alongside the ranking. They do not predict the outcome of a proposed plan.</p>
      {ranked.context.care.map(r => <p key={r.id}>Care · {r.at} · {r.summary}</p>)}
      {ranked.context.environment.map(r => <p key={r.id}>Environment · {r.at} · {r.measurement.type} · {r.measurement.value} {r.measurement.unit} · {r.measurement.kind}</p>)}
      {ranked.context.outcomes.map(r => <p key={r.id}>Reported outcome · {r.at} · {r.outcome || "Unknown"}</p>)}
      {ranked.context.missing.length > 0 && <p>Missing · {ranked.context.missing.join(", ")}</p>}
      {ranked.contextTruncated && <p>Older history is outside this review.</p>}
    </section>}
    <h4>Saved scenarios</h4>
    {!saved.length && <p>No scenarios saved.</p>}
    {saved.map(s => <article key={s.id}><strong>{s.name} · {s.created_at}</strong><p>{s.assumptions}</p>
      <p>{s.plan.wateringDays} days · {s.plan.light.replaceAll("_", " ")} · Soil: {s.plan.soil || "Unspecified"} · Nutrients: {s.plan.nutrients || "Unspecified"}</p>
      <button type="button" onClick={() => later(s.id)}>Compare with later observations</button>
    </article>)}
    {observations && <><h4>Observations after scenario {observations.id}</h4><p>{observations.limitations}</p>
      {observations.observations.length ? observations.observations.map(o => <p key={o.id}>{o.occurred_at} · {o.summary}</p>) : <p>No later observations recorded.</p>}
    </>}
  </section>;
}
