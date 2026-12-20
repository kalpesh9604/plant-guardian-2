import { useEffect, useMemo, useRef, useState } from "react";
import { paintLine } from "../services/leafVision";
import { readVisionCase } from "../services/visionDataset";
import { CATEGORY_OPTIONS, checkAnnotations, compareVersions, makeAnnotation, readAnnotation, readBlindImage, IMAGE_FORMAT } from "../services/visionValidation";
import { readLocalImage } from "../services/visionCanvas";
import RealDatasetDesk from "./RealDatasetDesk";
import FieldDatasetDesk from "./FieldDatasetDesk";

const categories = () => Object.fromEntries(Object.keys(CATEGORY_OPTIONS).map(k => [k, "unknown"]));
const blankMetadata = () => ({ id: "", sourceType: "user_provided", provenance: "", license: "", attribution: "",
  conditions: "", manuallyReviewed: false, categories: categories() });
const percent = n => n == null ? "—" : (100 * n).toFixed(1) + "%";
function download(record, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record)], { type: "application/json" }));
  const link = document.createElement("a"); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function readJson(file) {
  if (!file || file.size > 8 * 1024 * 1024) throw new Error("Choose a JSON file up to 8 MB.");
  return JSON.parse(await file.text());
}

function ValidationCanvas({ image, first, second, mode = "original", canvasRef, ...events }) {
  const own = useRef(null), ref = canvasRef || own;
  useEffect(() => {
    if (!image || !ref.current) return;
    const canvas = ref.current, ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = image.width; canvas.height = image.height;
    const pixels = new Uint8ClampedArray(image.rgba);
    for (let p = 0; p < image.width * image.height; p++) {
      const i = p * 4, a = !!first?.[p], b = !!second?.[p];
      if (mode === "mask") {
        pixels[i] = pixels[i+1] = pixels[i+2] = a ? 255 : 0; pixels[i+3] = 255;
      } else if (mode === "overlay" && a) {
        pixels[i] = pixels[i]*.5; pixels[i+1] = pixels[i+1]*.5+120; pixels[i+2] = pixels[i+2]*.5+45;
      } else if (mode === "difference" && (a || b)) {
        const color = a && b ? [45,220,110] : a ? [255,95,75] : [70,155,255];
        for (let c = 0; c < 3; c++) pixels[i+c] = pixels[i+c]*.4 + color[c]*.6;
      }
    }
    ctx.putImageData(new ImageData(pixels, image.width, image.height), 0, 0);
  }, [image, first, second, mode, ref]);
  return <canvas ref={ref} {...events} />;
}

function AnnotationDesk() {
  const [role, setRole] = useState("annotator"), [image, setImage] = useState(null);
  const [metadata, setMetadata] = useState(blankMetadata), [mask, setMask] = useState(null);
  const [pair, setPair] = useState(null), [error, setError] = useState("");
  const [id, setId] = useState(""), [reviewed, setReviewed] = useState(false), [permission, setPermission] = useState(false);
  const [tool, setTool] = useState("add"), [radius, setRadius] = useState(5), [view, setView] = useState("overlay");
  const [cursor, setCursor] = useState(null);
  const canvas = useRef(null), drawing = useRef(false), previous = useRef(null), maskRef = useRef(null), undo = useRef([]);
  const [pairView, setPairView] = useState(false);
  function initialize(img, meta, initial, annotations = null) {
    setImage(img); setMetadata({ ...blankMetadata(), ...meta, categories: meta?.categories || categories() });
    const next = initial || new Uint8Array(img.width * img.height);
    maskRef.current = next; setMask(next); setPair(annotations); setReviewed(false); setPermission(false);
    setCursor(null); setPairView(false); undo.current = []; setError("");
  }
  function changeRole(value) {
    setRole(value); setImage(null); setMask(null); maskRef.current = null; setPair(null);
    setReviewed(false); setPermission(false); setError(""); setCursor(null);
  }
  async function open(file, kind) {
    if (!file) return;
    setError("");
    try {
      if (kind === "pair") {
        const records = await Promise.all(Array.from(file).map(readJson));
        if (records.length !== 2) throw new Error("Choose exactly two independent annotations.");
        checkAnnotations(...records);
        const a = readAnnotation(records[0]);
        initialize(a, a.metadata, a.truth, records);
      } else if (kind === "case") {
        const record = await readJson(file);
        const data = record.format === IMAGE_FORMAT ? readBlindImage(record) : readVisionCase(record);
        if (data.metadata.sourceType === "synthetic") throw new Error("Choose a real photograph.");
        initialize(data, data.metadata, null);
      } else initialize(await readLocalImage(file), blankMetadata(), null);
    } catch (e) { setError(e.message); }
  }
  function position(e) {
    const r = canvas.current.getBoundingClientRect();
    return { x: Math.max(0, Math.min(image.width-1, Math.floor((e.clientX-r.left)*image.width/r.width))),
      y: Math.max(0, Math.min(image.height-1, Math.floor((e.clientY-r.top)*image.height/r.height))) };
  }
  function paint(p) {
    const next = paintLine(maskRef.current, image.width, image.height, previous.current || p, p, radius, tool === "add" ? 1 : 0);
    maskRef.current = next; setMask(next); previous.current = p; setReviewed(false); setPairView(false); setView("overlay");
  }
  function start(e) {
    if (!image) return;
    e.currentTarget.setPointerCapture(e.pointerId); undo.current.push(maskRef.current);
    if (undo.current.length > 20) undo.current.shift();
    drawing.current = true; previous.current = null; const p = position(e); setCursor(p); paint(p);
  }
  function move(e) {
    if (!image) return;
    const p = position(e); setCursor(p); if (drawing.current) paint(p);
  }
  function end() { drawing.current = false; previous.current = null; }
  function key(e) {
    const offsets = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] };
    if (!image) return;
    const p = cursor || { x: Math.floor(image.width/2), y: Math.floor(image.height/2) };
    if (offsets[e.key]) {
      e.preventDefault(); const [dx,dy] = offsets[e.key], step = e.shiftKey ? 10 : 1;
      setCursor({ x: Math.max(0,Math.min(image.width-1,p.x+dx*step)), y: Math.max(0,Math.min(image.height-1,p.y+dy*step)) });
    } else if (e.key === " ") {
      e.preventDefault(); undo.current.push(maskRef.current); previous.current = null; paint(p); previous.current = null;
    }
  }
  function save(e) {
    e.preventDefault(); setError("");
    try {
      const record = makeAnnotation(image, mask, metadata, { id, role, independent: true, reviewed });
      if (role === "adjudicator") {
        if (!pair) throw new Error("Load both annotations first.");
        checkAnnotations(...pair, record);
      }
      download(record, "plant-vision-" + role + ".json");
    } catch (err) { setError(err.message); }
  }
  const other = useMemo(() => pair ? readAnnotation(pair[1]).truth : null, [pair]);
  return <section className="vision-pane">
    <h4>Independent annotation</h4>
    <p>Annotate visible leaf pixels only. Include discolored tissue, exclude holes and background. Do not view automatic predictions before submitting a blind annotation.</p>
    <label>Annotation role<select value={role} onChange={e => changeRole(e.target.value)}>
      <option value="annotator">Blind annotator</option><option value="adjudicator">Adjudicator</option></select></label>
    {role === "annotator" ? <>
      <label>Open original photograph<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const f=e.target.files[0]; e.target.value=""; void open(f,"image"); }} /></label>
      <label>Open case for blind annotation<input type="file" accept=".json,application/json" onChange={e => { const f=e.target.files[0]; e.target.value=""; void open(f,"case"); }} /></label>
    </> : <label>Open two independent annotations<input type="file" multiple accept=".json,application/json" onChange={e => {
      const f=Array.from(e.target.files); e.target.value=""; void open(f,"pair");
    }} /></label>}
    {error && <p role="alert">{error}</p>}
    {image && <>
      <div className="vision-tools">
        {["original","overlay","mask"].map(v => <button type="button" key={v} aria-pressed={!pairView && view === v} onClick={() => { setPairView(false); setView(v); }}>{v}</button>)}
        {pair && <button type="button" aria-pressed={pairView} onClick={() => setPairView(true)}>Compare annotations</button>}
      </div>
      {pairView ? <p>Green is agreement, red is the first mask only, blue is the second mask only.</p> : null}
      <ValidationCanvas image={image} first={pairView ? readAnnotation(pair[0]).truth : mask} second={other}
        mode={pairView ? "difference" : view} canvasRef={canvas} tabIndex={0}
        aria-label="Annotation canvas. Use arrow keys to move and space to paint."
        onPointerDown={pairView ? undefined : start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={pairView ? undefined : key} />
      <div className="vision-tools">
        <button type="button" aria-pressed={tool === "add"} onClick={() => setTool("add")}>Add leaf</button>
        <button type="button" aria-pressed={tool === "erase"} onClick={() => setTool("erase")}>Erase</button>
        <button type="button" onClick={() => { const prev=undo.current.pop(); if (prev) { maskRef.current=prev; setMask(prev); setReviewed(false); } }}>Undo</button>
      </div>
      <label>Brush radius<input type="range" min="1" max="40" value={radius} onChange={e => setRadius(Number(e.target.value))} /></label>
      <form className="vision-form" onSubmit={save}>
        <label>Annotator ID<input required pattern="[a-zA-Z0-9_-]{2,60}" value={id} onChange={e => setId(e.target.value)} /></label>
        {[["id","Image ID"],["provenance","Image provenance"],["license","License or permission"],["conditions","Conditions and notes"]].map(([k,label]) =>
          <label key={k}>{label}<input required readOnly={!!pair} maxLength={{id:100,provenance:500,license:200,conditions:300}[k]} value={metadata[k]}
            onChange={e => setMetadata(m => ({ ...m, [k]: e.target.value }))} /></label>)}
        <label>Source type<select disabled={!!pair} value={metadata.sourceType} onChange={e => setMetadata(m => ({ ...m, sourceType:e.target.value }))}>
          <option value="user_provided">User provided</option><option value="licensed">Licensed</option></select></label>
        {metadata.sourceType === "licensed" && <label>Attribution<input required readOnly={!!pair} maxLength={500} value={metadata.attribution}
          onChange={e => setMetadata(m => ({ ...m, attribution:e.target.value }))} /></label>}
        {Object.entries(CATEGORY_OPTIONS).map(([key,values]) => <label key={key}>{key}<select disabled={!!pair} value={metadata.categories[key]}
          onChange={e => setMetadata(m => ({ ...m, categories:{ ...m.categories, [key]:e.target.value } }))}>
          {values.map(v => <option key={v} value={v}>{v}</option>)}</select></label>)}
        <label><input type="checkbox" required checked={permission} onChange={e => setPermission(e.target.checked)} /> I have permission to use this image.</label>
        <label><input type="checkbox" required checked={reviewed} onChange={e => setReviewed(e.target.checked)} />
          {pair ? "I independently adjudicated both masks and reviewed the entire final mask." : "I independently annotated and reviewed the entire image without seeing predictions or other annotations."}</label>
        <button type="submit">Download annotation</button>
      </form>
    </>}
  </section>;
}

function EvaluationDesk() {
  const [records, setRecords] = useState([]), [selected, setSelected] = useState(0), [failures, setFailures] = useState(false);
  const [error, setError] = useState("");
  const results = useMemo(() => records.map(compareVersions), [records]);
  const summaries = useMemo(() => ["synthetic", "real"].map(kind => {
    const all = results.filter(r => (r.image.metadata.sourceType === "synthetic") === (kind === "synthetic"));
    const scored = all.filter(r => r.eligible);
    const mean = (list, key, version = "currentMetrics") => {
      const values = list.map(r => r[version]?.[key]).filter(v => v != null);
      return values.length ? values.reduce((a,b) => a+b, 0) / values.length : null;
    };
    const positive = scored.filter(r => r.image.truth.some(Boolean));
    const categories = Object.entries(CATEGORY_OPTIONS).flatMap(([key,values]) => values.map(value => {
      const group = scored.filter(r => r.image.metadata.categories?.[key] === value);
      return { key, value, count:group.length, iou:mean(group,"iou") };
    }).filter(group => group.count));
    const priorities = ["Low","Medium","High"].map(priority => {
      const group = positive.filter(r => r.current.review === priority);
      return { priority, count:group.length, iou:mean(group,"iou") };
    });
    return { kind, count:all.length, scored:scored.length, current:mean(scored,"iou"),
      baseline:mean(scored,"iou","baselineMetrics"), categories, priorities };
  }).filter(group => group.count), [results]);
  const visible = results.map((r,i) => ({...r,i})).filter(r => !failures || (r.eligible && r.currentMetrics?.iou != null && r.currentMetrics.iou < .5));
  const chosen = visible.find(r => r.i === selected) || visible[0];
  async function open(files) {
    setError("");
    try {
      if (files.length > 30) throw new Error("Open at most 30 cases at a time.");
      const next = await Promise.all(files.map(readJson));
      next.forEach(readVisionCase); setRecords(next); setSelected(0); setFailures(false);
    } catch (e) { setError(e.message); }
  }
  return <section className="vision-pane">
    <h4>Segmentation evaluation</h4>
    <p>Open local case files. Real-photo scores require two blind annotations and separate adjudication. Synthetic and real cases are labelled separately.</p>
    <label>Open evaluation cases<input type="file" multiple accept=".json,application/json" onChange={e => {
      const files=Array.from(e.target.files); e.target.value=""; void open(files);
    }} /></label>
    {error && <p role="alert">{error}</p>}
    {!!records.length && <>
      {summaries.map(group => <section className="vision-results" key={group.kind}>
        <h5>{group.kind === "real" ? "Real photographs" : "Synthetic fixtures"}</h5>
        <p>{group.scored} of {group.count} scored · mean IoU {percent(group.current)} · baseline {percent(group.baseline)}</p>
        {!!group.scored && <details><summary>Category and review results</summary>
          <ul>{group.categories.map(c => <li key={c.key+c.value}>{c.key} / {c.value} · {c.count} · IoU {percent(c.iou)}</li>)}</ul>
          <p>Review priority on positive cases</p>
          <ul>{group.priorities.map(p => <li key={p.priority}>{p.priority} · {p.count} · IoU {percent(p.iou)}</li>)}</ul>
          <p>These groups describe observed quality. Review priority is not a probability.</p>
        </details>}
      </section>)}
      <label><input type="checkbox" checked={failures} onChange={e => setFailures(e.target.checked)} /> Show failures only (IoU below 0.5)</label>
      <div className="vision-tools">{visible.map(r => <button type="button" key={r.i} aria-pressed={chosen?.i === r.i}
        onClick={() => setSelected(r.i)}>{r.image.metadata.id}</button>)}</div>
      {!chosen && <p>No scored failures in the loaded cases.</p>}
      {chosen && <>
        <p>{chosen.image.metadata.id} · {chosen.image.metadata.sourceType} · {chosen.eligible ? "Scored" : "Unverified draft"}</p>
        <div className="vision-grid">
          {[["Original","original",null,null],[chosen.eligible ? "Ground truth" : "Draft mask","mask",chosen.image.truth,null],
            ["Prediction","mask",chosen.current.mask,null],["Comparison","difference",chosen.image.truth,chosen.current.mask]].map(([label,mode,a,b]) =>
            <figure key={label}><figcaption>{label}</figcaption><ValidationCanvas image={chosen.image} first={a} second={b} mode={mode} aria-label={label} /></figure>)}
        </div>
        <p>Green is agreement, red is truth only, blue is prediction only. Draft masks are not verified ground truth.</p>
        {chosen.eligible && <div className="vision-results">
          <p>Current · IoU {percent(chosen.currentMetrics.iou)} · Dice {percent(chosen.currentMetrics.dice)} · precision {percent(chosen.currentMetrics.precision)} · recall {percent(chosen.currentMetrics.recall)}</p>
          <p>Baseline · IoU {percent(chosen.baselineMetrics.iou)} · Dice {percent(chosen.baselineMetrics.dice)}</p>
        </div>}
        <p>Image quality · {chosen.current.quality.flags.join(", ") || "No exposure or contrast flags"}</p>
        <p>Segmentation review priority · {chosen.current.review}. This is an uncalibrated heuristic. Image quality and segmentation do not establish a biological diagnosis.</p>
        <ul>{chosen.current.warnings.map(w => <li key={w}>{w}</li>)}</ul>
      </>}
    </>}
  </section>;
}

export default function VisionValidation() {
  const [tab,setTab]=useState("cases");
  return <div className="vision-workspace">
    <div className="vision-tools" role="group" aria-label="Validation tools">
      <button type="button" aria-pressed={tab === "cases"} onClick={() => setTab("cases")}>Case tools</button>
      <button type="button" aria-pressed={tab === "dataset"} onClick={() => setTab("dataset")}>Real dataset</button>
      <button type="button" aria-pressed={tab === "field"} onClick={() => setTab("field")}>Field validation</button>
    </div>
    <div className="vision-grid vision-validation" style={{ display:tab === "cases" ? undefined : "none" }}>
      <AnnotationDesk /><EvaluationDesk />
    </div>
    <div style={{ display:tab === "dataset" ? undefined : "none" }}><RealDatasetDesk /></div>
    <div style={{ display:tab === "field" ? undefined : "none" }}><FieldDatasetDesk /></div>
  </div>;
}
