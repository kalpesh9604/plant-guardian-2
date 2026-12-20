import { useEffect, useState } from "react";
import { apiBlob, apiRequest } from "../services/api";
import { summarizeImage, summarizeRegion } from "../services/imageComparison";

const fullRegion = () => ({ x: 0, y: 0, width: 100, height: 100 });

function qualityNotes(metric) {
  const notes = [];
  if (!metric.pixels) notes.push("No opaque pixels were available.");
  if (metric.dark > 35) notes.push("Many pixels are dark.");
  if (metric.bright > 35) notes.push("Many pixels are very bright.");
  if (metric.edgeContrast < 2 && metric.verticalContrast < 2) notes.push("Little local contrast is visible.");
  return notes.length ? notes.join(" ") : "No exposure or contrast flags from these simple checks.";
}

function RegionComparison({ blobs, urls, onRegions }) {
  const [regions, setRegions] = useState([fullRegion(), fullRegion()]);
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState("");
  async function calculate(event) {
    event.preventDefault(); setError("");
    if (regions.some(r => r.x + r.width > 100 || r.y + r.height > 100 || r.width < 1 || r.height < 1)) {
      setError("Keep each region inside its image, with width and height of at least 1%."); return;
    }
    try {
      setMetrics(await Promise.all(blobs.map((blob, i) => summarizeRegion(blob, regions[i]))));
      onRegions(regions);
    } catch (e) { setError(e.message); }
  }
  return <details><summary>Compare selected leaf regions</summary>
    <p>Adjust the boxes around comparable visible leaves. Results describe colors inside the boxes. Different framing or scale can change the result.</p>
    <form className="intelligence-form" onSubmit={calculate}>
      <div className="intelligence-grid">{regions.map((r, i) => <fieldset key={i}>
        <legend>{i ? "Later image" : "Earlier image"}</legend>
        <div className="region-image"><img src={urls[i]} alt={i ? "Later region selection" : "Earlier region selection"} />
          <span style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.width}%`, height: `${r.height}%` }} /></div>
        {Object.entries(r).map(([key, value]) => <label key={key}>{key} (%)<input type="number" min={key === "width" || key === "height" ? 1 : 0} max="100" required value={value}
          onChange={e => { setRegions(current => current.map((item, j) => j === i ? { ...item, [key]: Number(e.target.value) } : item)); setMetrics(null); onRegions(null); }} /></label>)}
      </fieldset>)}</div>
      <button>Compare selected regions</button>{error && <p role="alert">{error}</p>}
    </form>
    {metrics && <><p>Selected regions · green-like {metrics[0].green}% → {metrics[1].green}% · yellow-like {metrics[0].yellow}% → {metrics[1].yellow}% · brown-like {metrics[0].brown}% → {metrics[1].brown}%.</p>
      <p>Local contrast (horizontal / vertical) · {metrics.map(m => `${m.edgeContrast} / ${m.verticalContrast}`).join(" → ")}. This is a texture proxy affected by scale and lighting.</p></>}
  </details>;
}

export default function VisualGrowthComparison({ plantId, onOpenVision }) {
  const [photos, setPhotos] = useState([]);
  const [reports, setReports] = useState([]);
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [comparison, setComparison] = useState(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [regions, setRegions] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      apiRequest(`/memory/plants/${plantId}/photos`, { signal: controller.signal }),
      apiRequest(`/intelligence/plants/${plantId}/visual-comparisons`, { signal: controller.signal })
    ]).then(([p, r]) => { setPhotos(p.photos); setReports(r.reports); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [plantId, revision]);
  useEffect(() => () => { if (comparison) comparison.urls.forEach(url => URL.revokeObjectURL(url)); }, [comparison]);

  async function compare(event) {
    event.preventDefault(); setError("");
    const first = photos.find(p => p.id === Number(before));
    const second = photos.find(p => p.id === Number(after));
    if (!first || !second || first.created_at >= second.created_at) { setError("Choose two photos in date order."); return; }
    setBusy(true);
    try {
      const blobs = await Promise.all([first, second].map(p => apiBlob(`/memory/plants/${plantId}/photos/${p.id}/content`)));
      const metrics = await Promise.all(blobs.map(summarizeImage));
      setRegions(null);
      setComparison({ first, second, metrics, blobs, urls: blobs.map(blob => URL.createObjectURL(blob)) });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  async function save(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await apiRequest(`/intelligence/plants/${plantId}/visual-comparisons`, { method: "POST",
        body: JSON.stringify({ beforeId: comparison.first.id, afterId: comparison.second.id, notes, regions }) });
      setBefore(""); setAfter(""); setComparison(null); setNotes("");
      setRevision(value => value + 1);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  const options = photos.map(p => <option key={p.id} value={p.id}>{p.created_at} · photo {p.id}</option>);
  return <section className="intelligence-section">
    <h3>Visual growth comparison</h3>
    {onOpenVision && <button type="button" onClick={onOpenVision}>Open Vision workspace</button>}
    <p>Compare private photos side by side. Color summaries cover the whole frame and vary with lighting, background and framing. They cannot measure growth or diagnose damage.</p>
    {error && <p role="alert">{error}</p>}
    {photos.length < 2 && <p>Save two photos on different dates in Plant Memory to compare them.</p>}
    {photos.length >= 2 && <form onSubmit={compare} className="intelligence-form">
      <label>Earlier photo<select required value={before} onChange={e => { setBefore(e.target.value); setComparison(null); }}><option value="">Select photo</option>{options}</select></label>
      <label>Later photo<select required value={after} onChange={e => { setAfter(e.target.value); setComparison(null); }}><option value="">Select photo</option>{options}</select></label>
      <button disabled={busy}>Compare photos</button>
    </form>}
    {comparison && <><div className="intelligence-grid">{comparison.urls.map((url, i) => <figure key={url}>
      <img src={url} alt={i ? "Later plant photo" : "Earlier plant photo"} />
      <figcaption>{(i ? comparison.second : comparison.first).created_at}</figcaption>
    </figure>)}</div>
      <h4>Whole-frame color report</h4>
      {[["green", "Green-like"], ["yellow", "Yellow-like"], ["brown", "Brown-like"], ["dark", "Dark pixels"], ["bright", "Bright pixels"]].map(([key, title]) =>
        <p key={key}>{title} · {comparison.metrics[0][key]}% → {comparison.metrics[1][key]}%</p>)}
      <p>Horizontal edge contrast · {comparison.metrics[0].edgeContrast} → {comparison.metrics[1].edgeContrast}. Low contrast can reflect blur or a plain background; it cannot establish image quality on its own.</p>
      <p>Image quality checks · Earlier: {qualityNotes(comparison.metrics[0])} Later: {qualityNotes(comparison.metrics[1])} These checks are uncalibrated.</p>
      <RegionComparison blobs={comparison.blobs} urls={comparison.urls} onRegions={setRegions} />
      <form className="intelligence-form" onSubmit={save}>
        <label>Your visible changes, including damage or growth<textarea required maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
        <button disabled={busy}>Save comparison to plant memory</button>
      </form>
    </>}
    {reports.length > 0 && <><h4>Saved comparisons</h4>{reports.map(r => <article key={r.id}>
      <p>{r.comparison.beforeAt} → {r.comparison.afterAt}</p><p>{r.comparison.notes}</p><small>User-reported comparison</small>
    </article>)}</>}
  </section>;
}
