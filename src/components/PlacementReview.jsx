import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";

const newLocation = () => ({ name: "", light: "unknown", basis: "user_reported", window: "unknown", temperature: "", humidity: "", soil: "" });
const numeric = value => value === "" ? null : Number(value);
const range = (min, max) => min === "" && max === "" ? null : { min: numeric(min), max: numeric(max) };
export default function PlacementReview({ plantId }) {
  const [locations, setLocations] = useState([newLocation()]);
  const [targets, setTargets] = useState({ tMin: "", tMax: "", hMin: "", hMax: "" });
  const [reviews, setReviews] = useState([]);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`/intelligence/plants/${plantId}/placement-reviews`, { signal: controller.signal })
      .then(r => setReviews(r.reviews)).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [plantId, revision]);
  function update(i, key, value) {
    setLocations(current => current.map((l, index) => index === i ? { ...l, [key]: value } : l));
  }
  async function save(event) {
    event.preventDefault(); setError("");
    if ((targets.tMin === "") !== (targets.tMax === "") || (targets.hMin === "") !== (targets.hMax === "")) {
      setError("Enter both ends of a target range or leave both blank."); return;
    }
    setBusy(true);
    try {
      await apiRequest(`/intelligence/plants/${plantId}/placement-reviews`, { method: "POST", body: JSON.stringify({
        locations: locations.map(l => ({ ...l, temperature: numeric(l.temperature), humidity: numeric(l.humidity) })),
        temperatureRange: range(targets.tMin, targets.tMax), humidityRange: range(targets.hMin, targets.hMax)
      }) });
      setRevision(v => v + 1);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <section className="intelligence-section"><h3>Environmental placement review</h3>
    <p>Compare locations using your recorded conditions and optional target ranges. Unknown values remain unknown.</p>
    {error && <p role="alert">{error}</p>}
    <form className="intelligence-form" onSubmit={save}>
      <div className="intelligence-grid">{locations.map((l, i) => <fieldset className="intelligence-form" key={i}>
        <legend>Location {i + 1}</legend>
        <label>Location name<input required maxLength={80} value={l.name} onChange={e => update(i, "name", e.target.value)} /></label>
        <label>Light<select value={l.light} onChange={e => update(i, "light", e.target.value)}>
          {["unknown", "low", "indirect", "bright_indirect", "direct"].map(v => <option key={v} value={v}>{v.replaceAll("_", " ")}</option>)}
        </select></label>
        <label>Value basis<select value={l.basis} onChange={e => update(i, "basis", e.target.value)}>
          {["user_reported", "measured", "estimated"].map(v => <option key={v} value={v}>{v.replaceAll("_", " ")}</option>)}
        </select></label>
        <label>Window direction<select value={l.window} onChange={e => update(i, "window", e.target.value)}>
          {["unknown", "north", "south", "east", "west", "other"].map(v => <option key={v}>{v}</option>)}
        </select></label>
        <label>Temperature °C<input type="number" step="any" min="-20" max="60" value={l.temperature} onChange={e => update(i, "temperature", e.target.value)} /></label>
        <label>Humidity %<input type="number" step="any" min="0" max="100" value={l.humidity} onChange={e => update(i, "humidity", e.target.value)} /></label>
        <label>Soil and drainage notes<input maxLength={300} value={l.soil} onChange={e => update(i, "soil", e.target.value)} /></label>
        {locations.length > 1 && <button type="button" onClick={() => setLocations(locations.filter((_, j) => i !== j))}>Remove draft location</button>}
      </fieldset>)}</div>
      {locations.length < 4 && <button type="button" onClick={() => setLocations([...locations, newLocation()])}>Add location</button>}
      <fieldset className="intelligence-form"><legend>Optional owner-entered targets</legend>
        {[["tMin", "Minimum temperature °C", -20, 60], ["tMax", "Maximum temperature °C", -20, 60],
          ["hMin", "Minimum humidity %", 0, 100], ["hMax", "Maximum humidity %", 0, 100]].map(([key, label, min, max]) =>
          <label key={key}>{label}<input type="number" step="any" min={min} max={max} value={targets[key]}
            onChange={e => setTargets({ ...targets, [key]: e.target.value })} /></label>)}
      </fieldset>
      <button disabled={busy}>Save placement comparison</button>
    </form>
    {reviews.map(r => <article key={r.id} className="intelligence-flag"><h4>Saved comparison · {r.at}</h4>
      {r.locations.map((l, i) => <div key={i}><strong>{l.name} · {l.matches}/{l.assessed} assessed matches</strong>
        <p>{l.basis} · window {l.window} · {l.soil || "No soil notes"}</p>
        {l.checks.map(c => <p key={c.label}>{c.label} · {c.result} · {c.basis}</p>)}
      </div>)}
      {r.source && <a href={r.source.url} target="_blank" rel="noopener noreferrer">{r.source.title}</a>}
      <p>{r.limitations}</p>
    </article>)}
  </section>;
}
