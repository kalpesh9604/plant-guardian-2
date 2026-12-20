import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeRegion, maskRegions, paintLine, segmentLeaves, splitRegion } from "../services/leafVision";
import { makeVisionCase, readVisionCase } from "../services/visionDataset";
import { readLocalImage, drawVision, readBinaryMask, maskPng } from "../services/visionCanvas";
import { apiBlob, apiRequest } from "../services/api";
import VisionValidation from "./VisionValidation";
import "./VisionWorkspace.css";

const percent = n => (n * 100).toFixed(1) + "%";
const emptyMetadata = { id: "", sourceType: "user_provided", provenance: "", license: "", attribution: "", conditions: "", manuallyReviewed: false };

function downloadCase(record) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url; link.download = "plant-vision-case.json"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function VisionPane({ title, plants, onAnalysis }) {
  const [image, setImage] = useState(null);
  const [mask, setMask] = useState(null);
  const [selected, setSelected] = useState(0);
  const [partition, setPartition] = useState(null);
  const [seeds, setSeeds] = useState([]);
  const [tool, setTool] = useState("select");
  const [radius, setRadius] = useState(5);
  const [overlay, setOverlay] = useState(true);
  const [cursor, setCursor] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [plant, setPlant] = useState("");
  const [photos, setPhotos] = useState([]);
  const [photo, setPhoto] = useState("");
  const [metadata, setMetadata] = useState({ ...emptyMetadata });
  const [corrected, setCorrected] = useState(false);
  const canvas = useRef(null), drawing = useRef(false), previousPoint = useRef(null), undo = useRef([]), maskRef = useRef(null), request = useRef(0);
  const automatic = useMemo(() => image ? segmentLeaves(image.rgba, image.width, image.height) : null, [image]);
  const components = useMemo(() => partition || (mask && image ? maskRegions(mask, image.width, image.height) : null), [mask, image, partition]);
  const region = components?.regions.find(r => r.id === selected) || components?.regions[0];
  const analysis = useMemo(() => region && components && image
    ? analyzeRegion(image.rgba, image.width, image.height, components.labels, region) : null, [region, components, image]);

  useEffect(() => { onAnalysis(analysis); }, [analysis, onAnalysis]);
  useEffect(() => {
    if (!image || !components) return;
    drawVision(canvas.current, image, components.labels, region?.id || 0, overlay);
    if (cursor && tool !== "select" && canvas.current) {
      const ctx = canvas.current.getContext("2d");
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cursor.x, cursor.y, tool === "split" ? 3 : radius, 0, Math.PI * 2); ctx.stroke();
    }
    if (seeds.length && canvas.current) {
      const ctx = canvas.current.getContext("2d");
      ctx.strokeStyle = "#ffbd48"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(seeds[0].x, seeds[0].y, 4, 0, Math.PI * 2); ctx.stroke();
    }
  }, [image, components, region, overlay, cursor, tool, radius, seeds]);
  useEffect(() => {
    if (!plant) return;
    const controller = new AbortController();
    apiRequest(`/memory/plants/${plant}/photos`, { signal: controller.signal }).then(r => setPhotos(r.photos))
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [plant]);
  useEffect(() => () => { request.current++; }, []);

  function resetImage(data, initialMask = null, meta = null) {
    const result = initialMask || segmentLeaves(data.rgba, data.width, data.height).mask;
    setImage(data); setMask(result); maskRef.current = result; setSelected(0);
    setPartition(null); setSeeds([]);
    setCorrected(Boolean(initialMask)); setCursor(null); undo.current = []; setTool("select"); setOverlay(true);
    setMetadata(meta ? { ...meta, manuallyReviewed: false } : { ...emptyMetadata });
  }
  async function load(getBlob) {
    const id = ++request.current;
    setBusy(true); setError(""); setImage(null); setMask(null); maskRef.current = null;
    try {
      const blob = await getBlob();
      const data = await readLocalImage(blob);
      if (id === request.current) resetImage(data);
    } catch (e) { if (id === request.current) setError(e.message || "Image could not be loaded."); }
    finally { if (id === request.current) setBusy(false); }
  }
  async function importCase(file) {
    if (!file) return;
    const id = ++request.current;
    setBusy(true); setError(""); setImage(null); setMask(null); maskRef.current = null;
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error("Evaluation case is too large.");
      const record = JSON.parse(await file.text()), data = readVisionCase(record);
      if (id === request.current) resetImage(data, data.truth, data.metadata);
    } catch (e) { if (id === request.current) setError(e.message || "Invalid evaluation case."); }
    finally { if (id === request.current) setBusy(false); }
  }
  function point(event) {
    const rect = canvas.current.getBoundingClientRect();
    return { x: Math.max(0, Math.min(image.width-1, Math.floor((event.clientX-rect.left)*image.width/rect.width))),
      y: Math.max(0, Math.min(image.height-1, Math.floor((event.clientY-rect.top)*image.height/rect.height))) };
  }
  function snapshot() {
    undo.current.push({ mask: maskRef.current, partition, corrected });
    if (undo.current.length > 10) undo.current.shift();
  }
  function paint(p) {
    const next = paintLine(maskRef.current, image.width, image.height, previousPoint.current || p, p, radius, tool === "add" ? 1 : 0);
    previousPoint.current = p;
    maskRef.current = next; setMask(next); setCorrected(true);
    setPartition(null); setSeeds([]);
    setMetadata(m => ({ ...m, manuallyReviewed: false }));
  }
  function splitPoint(p) {
    const id = components.labels[p.y*image.width+p.x];
    if (!id) { setError("Choose a point inside a region."); return; }
    if (!seeds.length) { setSeeds([{ ...p, id }]); setError(""); return; }
    try {
      const result = splitRegion(components.labels, image.width, image.height, seeds[0].id, [seeds[0], p]);
      snapshot(); setPartition(result); setSelected(result.labels[p.y*image.width+p.x]); setSeeds([]); setCorrected(true); setError("");
      setMetadata(m => ({ ...m, manuallyReviewed: false }));
    } catch (e) { setSeeds([]); setError(e.message); }
  }
  function down(event) {
    if (!image || !components) return;
    const p = point(event);
    if (tool === "select") { setSelected(components.labels[p.y*image.width+p.x]); return; }
    if (tool === "split") { splitPoint(p); return; }
    event.currentTarget.setPointerCapture(event.pointerId);
    snapshot(); drawing.current = true; previousPoint.current = p; setCursor(p); paint(p);
  }
  function move(event) {
    if (!image || tool === "select") return;
    const p = point(event); setCursor(p);
    if (drawing.current) paint(p);
  }
  function key(event) {
    if (!image || tool === "select") return;
    const offsets = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] };
    const p = cursor || { x: Math.floor(image.width/2), y: Math.floor(image.height/2) };
    if (offsets[event.key]) {
      event.preventDefault(); const [dx,dy] = offsets[event.key];
      const step = event.shiftKey ? 10 : 1;
      setCursor({ x: Math.max(0, Math.min(image.width-1, p.x+dx*step)), y: Math.max(0, Math.min(image.height-1, p.y+dy*step)) });
    } else if (event.key === " ") {
      event.preventDefault(); setCursor(p);
      if (tool === "split") splitPoint(p);
      else { snapshot(); previousPoint.current = p; paint(p); previousPoint.current = null; }
    }
  }
  function restore() {
    const previous = undo.current.pop();
    if (!previous) return;
    maskRef.current = previous.mask; setMask(previous.mask); setPartition(previous.partition); setCorrected(previous.corrected); setSeeds([]);
    setMetadata(m => ({ ...m, manuallyReviewed: false }));
  }
  function retry() {
    snapshot();
    maskRef.current = automatic.mask; setMask(automatic.mask); setSelected(0); setCorrected(false); setPartition(null); setSeeds([]);
    setMetadata(m => ({ ...m, manuallyReviewed: false }));
  }
  function exportRecord(event) {
    event.preventDefault(); setError("");
    try { downloadCase(makeVisionCase(image, mask, metadata)); }
    catch (e) { setError(e.message); }
  }
  async function importMask(file) {
    if (!file || !image) return;
    setError("");
    const id = request.current;
    try {
      const next = await readBinaryMask(file, image.width, image.height);
      if (id !== request.current) return;
      snapshot(); maskRef.current = next; setMask(next); setCorrected(true); setSelected(0); setPartition(null); setSeeds([]);
      setMetadata(m => ({ ...m, manuallyReviewed: false }));
    } catch (e) { if (id === request.current) setError(e.message); }
  }
  function exportMask() {
    setError("");
    try {
      const link = document.createElement("a");
      link.href = maskPng(mask, image.width, image.height); link.download = "leaf-mask.png"; link.click();
    } catch (e) { setError(e.message); }
  }
  return <section className="vision-pane" aria-label={title}>
    <h3>{title}</h3>
    <label>Open local image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => {
      const file = e.target.files?.[0]; e.target.value = ""; if (file) load(() => Promise.resolve(file));
    }} /></label>
    <label>Open evaluation case<input type="file" accept="application/json,.json" onChange={e => {
      const file = e.target.files?.[0]; e.target.value = ""; void importCase(file);
    }} /></label>
    {plants.length > 0 && <details><summary>Use a saved private photo</summary>
      <label>Saved plant<select value={plant} onChange={e => { setPlant(e.target.value); setPhotos([]); setPhoto(""); setError(""); }}>
        <option value="">Choose plant</option>{plants.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Saved photo<select value={photo} onChange={e => setPhoto(e.target.value)}>
        <option value="">Choose photo</option>{photos.map(p => <option key={p.id} value={p.id}>{p.created_at} · {p.id}</option>)}</select></label>
      <button type="button" disabled={!plant || !photo || busy} onClick={() => load(() => apiBlob(`/memory/plants/${plant}/photos/${photo}/content`))}>Open saved photo</button>
    </details>}
    {busy && <p role="status">Loading image…</p>}
    {error && <p role="alert">{error}</p>}
    {image && components && automatic && <>
      <label><input type="checkbox" checked={overlay} onChange={e => setOverlay(e.target.checked)} /> Show segmentation overlay</label>
      <canvas ref={canvas} tabIndex={0} aria-label={title + " image canvas. In correction mode use arrow keys to move and space to paint."}
        onPointerDown={down} onPointerMove={move} onPointerUp={() => { drawing.current = false; previousPoint.current = null; }}
        onPointerCancel={() => { drawing.current = false; previousPoint.current = null; }} onPointerLeave={() => { if (!drawing.current) setCursor(null); }} onKeyDown={key} />
      <p>{image.width} × {image.height} analysis pixels · {components.regions.length} {partition ? "selected regions" : "connected regions"}</p>
      <p>Review priority · {corrected ? "Manually edited" : automatic.review} (uncalibrated)</p>
      <p>Image quality · dark {percent(automatic.quality.darkFraction)} · bright {percent(automatic.quality.brightFraction)} · local contrast {automatic.quality.contrast.toFixed(1)}</p>
      <p>Review priority uses exposure, contrast, coverage and connected regions. It does not measure correctness.</p>
      {automatic.warnings.length > 0 && <ul>{automatic.warnings.map(w => <li key={w}>{w}</li>)}</ul>}
      <label>Individual region<select value={region?.id || ""} onChange={e => setSelected(Number(e.target.value))}>
        {!region && <option value="">No regions</option>}{components.regions.slice(0, 500).map(r => <option key={r.id} value={r.id}>Region {r.id} · {r.area} pixels</option>)}
      </select></label>
      <div className="vision-tools" role="group" aria-label="Mask tools">{[["select","Select"],["add","Add mask"],["erase","Erase mask"],["split","Split region"]].map(([v,label]) =>
        <button type="button" key={v} aria-pressed={tool === v} onClick={() => { setTool(v); setCursor(null); setSeeds([]); setOverlay(true); }}>{label}</button>)}</div>
      {["add", "erase"].includes(tool) && <label>Brush radius (pixels)<input type="range" min="1" max="40" value={radius} onChange={e => setRadius(Number(e.target.value))} /></label>}
      {tool === "split" && <p role="status">Choose two points in the same connected region. {seeds.length ? "Choose the second point." : "Choose the first point."} The split estimates visible boundaries.</p>}
      <div className="vision-tools"><button type="button" onClick={restore}>Undo stroke</button>
        <button type="button" onClick={retry}>Retry automatic mask</button>
        <button type="button" onClick={exportMask}>Download mask PNG</button></div>
      <label>Import corrected binary mask<input type="file" accept="image/png" onChange={e => {
        const file = e.target.files?.[0]; e.target.value = ""; void importMask(file);
      }} /></label>
      <small>Use an opaque black and white PNG matching the displayed analysis dimensions. White marks foreground.</small>
      {analysis ? <div className="vision-results"><h4>Selected region observations</h4>
        <p>Green-like {percent(analysis.green)} · yellow-like {percent(analysis.yellow)} · brown-like {percent(analysis.brown)}</p>
        <p>Local texture contrast {analysis.texture.toFixed(1)} · boundary {analysis.perimeter} pixels</p>
        <p>Aspect ratio {analysis.aspectRatio.toFixed(2)} · box fill {percent(analysis.boxFill)}</p>
        <p>{analysis.spotClusters} color clusters · {analysis.holes} enclosed gaps ({analysis.holePixels} pixels)</p>
      </div> : <p>No region to analyze. Use the add brush to correct the mask.</p>}
      <p>Color clusters and gaps can reflect markings, shadows, occlusion or mask errors. The color mask can miss brown tissue. Correct the mask before interpreting these observations. They do not establish damage or disease.</p>
      <details><summary>Export evaluation case</summary>
        <form onSubmit={exportRecord} className="vision-form">
          {[["id","Case ID"],["provenance","Image provenance"],["license","License or permission"],["conditions","Lighting, background and overlap"]].map(([k,label]) =>
            <label key={k}>{label}<input required maxLength={k === "id" ? 100 : k === "license" ? 200 : k === "conditions" ? 300 : 500}
              value={metadata[k]} onChange={e => setMetadata(m => ({ ...m, [k]: e.target.value }))} /></label>)}
          <label>Source type<select value={metadata.sourceType} onChange={e => setMetadata(m => ({ ...m, sourceType: e.target.value }))}>
            {metadata.sourceType === "synthetic" && <option value="synthetic">Synthetic</option>}
            <option value="user_provided">User provided</option><option value="licensed">Licensed</option></select></label>
          {metadata.sourceType === "licensed" && <label>Attribution<input required maxLength={500} value={metadata.attribution}
            onChange={e => setMetadata(m => ({ ...m, attribution: e.target.value }))} /></label>}
          <label><input type="checkbox" required /> I have permission to include this image in the evaluation dataset</label>
          <label><input type="checkbox" checked={metadata.manuallyReviewed} onChange={e => setMetadata(m => ({ ...m, manuallyReviewed: e.target.checked }))} />
            I manually verified the entire mask against the image</label>
          <button type="submit">Download case JSON</button>
        </form>
      </details>
    </>}
  </section>;
}

export default function VisionWorkspace({ plants = [] }) {
  const [results, setResults] = useState([null, null]);
  const [mode, setMode] = useState("analysis");
  const first = useCallback(value => setResults(r => [value, r[1]]), []);
  const second = useCallback(value => setResults(r => [r[0], value]), []);
  return <section className="vision-workspace">
    <h3>Plant Vision workspace</h3>
    <div className="vision-tools" role="group" aria-label="Vision workspace views">
      <button type="button" aria-pressed={mode === "analysis"} onClick={() => setMode("analysis")}>Image analysis</button>
      <button type="button" aria-pressed={mode === "validation"} onClick={() => setMode("validation")}>Validation workspace</button>
    </div>
    <div style={{ display: mode === "analysis" ? undefined : "none" }}>
    <p>Local color segmentation suggests connected regions. Green backgrounds, shadows and overlapping leaves can produce incorrect or merged regions. Review and correct masks before relying on them.</p>
    <div className="vision-grid"><VisionPane title="Earlier image" plants={plants} onAnalysis={first} />
      <VisionPane title="Later image" plants={plants} onAnalysis={second} /></div>
    {results.every(Boolean) && <section className="vision-results"><h4>Selected region comparison</h4>
      <p>Green-like {percent(results[0].green)} → {percent(results[1].green)}</p>
      <p>Yellow-like {percent(results[0].yellow)} → {percent(results[1].yellow)} · brown-like {percent(results[0].brown)} → {percent(results[1].brown)}</p>
      <p>Aspect ratio {results[0].aspectRatio.toFixed(2)} → {results[1].aspectRatio.toFixed(2)} · texture {results[0].texture.toFixed(1)} → {results[1].texture.toFixed(1)}</p>
      <p>Different framing, lighting and mask selection affect these observations. They do not measure biological growth.</p>
    </section>}
    </div>
    <div style={{ display: mode === "validation" ? undefined : "none" }}><VisionValidation /></div>
  </section>;
}
