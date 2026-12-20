import { useEffect, useMemo, useRef, useState } from "react";
import { paintLine, segmentLeaves, maskMetrics } from "../services/leafVision";
import { readLocalImage } from "../services/visionCanvas";
import { REAL_ANNOTATION, REAL_FINAL, REAL_CONDITIONS, SPLITS, assertAnnotationOwner, makeRealAnnotation,
  readRealAnnotation, readRealFinal, reviewRealAnnotations, summarizeRealScores, validateRegistry } from "../services/realVisionDataset";

const validId = id => /^[a-zA-Z0-9_-]{2,60}$/.test(id);
const pct = n => n == null ? "—" : (n*100).toFixed(1)+"%";
function download(record, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record)], { type:"application/json" }));
  const a = document.createElement("a"); a.href=url; a.download=name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function json(file) {
  if (!file || file.size > 8*1024*1024) throw new Error("Choose a JSON file under 8 MB.");
  return JSON.parse(await file.text());
}
async function verifiedImage(file, entry) {
  if (!file) throw new Error("Image file is missing.");
  const bytes = await file.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), v => v.toString(16).padStart(2,"0")).join("");
  if (hash !== entry.sha256) throw new Error("Image hash does not match the registry.");
  return readLocalImage(file);
}
const fresh = conditions => ({ instances:[], selected:0, conditions:{ ...conditions }, emptyConfirmed:false });
function CanvasView({ image, layers, selected, mode, events }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!image || !ref.current) return;
    const canvas=ref.current, ctx=canvas.getContext("2d"); if (!ctx) return;
    canvas.width=image.width; canvas.height=image.height;
    const pixels = new Uint8ClampedArray(image.rgba);
    for (let p=0; p<image.width*image.height; p++) {
      let color=null;
      if (mode === "annotations") {
        const a=layers[0]?.mask?.[p], b=layers[1]?.mask?.[p];
        color=a && b ? [40,220,100] : a ? [255,85,70] : b ? [65,145,255] : null;
      } else if (mode === "overlay") {
        const i=layers.findIndex(l => l.mask[p]);
        if (i >= 0) color=layers[i].damage?.[p] ? [255,75,65] : i === selected ? [250,190,55] : [40,205,125];
      }
      if (color) for (let c=0; c<3; c++) pixels[p*4+c]=pixels[p*4+c]*.45+color[c]*.55;
    }
    ctx.putImageData(new ImageData(pixels,image.width,image.height),0,0);
  }, [image,layers,selected,mode]);
  return <canvas ref={ref} aria-label="Real dataset image canvas" {...events} />;
}

function RegionEditor({ entry, image, draft, update, actor, role, onSubmit }) {
  const [tool,setTool]=useState("leaf"), [radius,setRadius]=useState(4), [view,setView]=useState("overlay");
  const [reviewed,setReviewed]=useState(false), [error,setError]=useState("");
  const [pair,setPair]=useState(null), [compare,setCompare]=useState(false), [comparison,setComparison]=useState("foreground");
  const drawing=useRef(false), previous=useRef(null), undo=useRef([]), cursor=useRef(null);
  const ready=validId(actor) && (role === "annotator" || !!pair);
  function snapshot() { undo.current.push(draft); if (undo.current.length > 30) undo.current.shift(); }
  function change(fn) { update(fn); setReviewed(false); }
  function add() {
    if (draft.instances.length >= 64) { setError("At most 64 leaf regions are supported."); return; }
    snapshot();
    change(d => {
      let n=1; while (d.instances.some(i => i.id === "leaf-"+n)) n++;
      const size=image.width*image.height;
      return { ...d, selected:d.instances.length, emptyConfirmed:false,
        instances:[...d.instances,{ id:"leaf-"+n, mask:new Uint8Array(size), damage:new Uint8Array(size) }] };
    });
  }
  function point(e) {
    const r=e.currentTarget.getBoundingClientRect();
    return { x:Math.max(0,Math.min(image.width-1,Math.floor((e.clientX-r.left)*image.width/r.width))),
      y:Math.max(0,Math.min(image.height-1,Math.floor((e.clientY-r.top)*image.height/r.height))) };
  }
  function paint(p) {
    const from=previous.current || p; previous.current=p;
    change(d => {
      const current=d.instances[d.selected]; if (!current) return d;
      const target=tool.includes("damage") ? current.damage : current.mask;
      const next=paintLine(target,image.width,image.height,from,p,radius,tool.startsWith("erase") ? 0 : 1);
      const mask=Uint8Array.from(current.mask), damage=Uint8Array.from(current.damage);
      for (let i=0; i<next.length; i++) {
        if (tool.includes("damage")) damage[i]=mask[i] ? next[i] : 0;
        else if (!next[i]) { mask[i]=0; damage[i]=0; }
        else if (!d.instances.some((l,j) => j !== d.selected && l.mask[i])) mask[i]=1;
      }
      return { ...d, instances:d.instances.map((l,j) => j === d.selected ? { ...l,mask,damage } : l), emptyConfirmed:false };
    });
    setView("overlay"); setCompare(false);
  }
  function down(e) {
    if (!ready || !draft.instances.length || compare) return;
    e.currentTarget.setPointerCapture(e.pointerId); snapshot(); drawing.current=true; previous.current=null; paint(point(e));
  }
  function move(e) { if (drawing.current) paint(point(e)); }
  function end() { drawing.current=false; previous.current=null; }
  function key(e) {
    if (!ready || compare || !draft.instances.length) return;
    const offsets={ ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1] };
    const p=cursor.current || { x:Math.floor(image.width/2), y:Math.floor(image.height/2) };
    if (offsets[e.key]) {
      e.preventDefault(); const [dx,dy]=offsets[e.key], step=e.shiftKey ? 10 : 1;
      cursor.current={ x:Math.max(0,Math.min(image.width-1,p.x+dx*step)), y:Math.max(0,Math.min(image.height-1,p.y+dy*step)) };
    } else if (e.key === " ") {
      e.preventDefault(); snapshot(); previous.current=null; paint(p); previous.current=null;
    }
  }
  async function resume(file) {
    try {
      const a=assertAnnotationOwner(await json(file),entry,actor);
      if (a.width !== image.width || a.height !== image.height) throw new Error("Annotation dimensions differ.");
      snapshot(); change(() => ({ instances:a.instances, selected:0, conditions:a.conditions, emptyConfirmed:!a.instances.length }));
      setError("");
    } catch (e) { setError(e.message); }
  }
  async function openPair(files) {
    try {
      const records=await Promise.all(files.map(json));
      if (records.length !== 2) throw new Error("Choose two independent annotations.");
      const result=reviewRealAnnotations(...records,entry);
      const a=readRealAnnotation(records[0],entry), b=readRealAnnotation(records[1],entry);
      if (a.width !== image.width || a.height !== image.height || records.some(r => r.annotation.id.toLowerCase() === actor.toLowerCase()))
        throw new Error("Use a distinct adjudicator and matching image dimensions.");
      setPair({ records, first:a, second:b, agreement:result.agreement });
      snapshot(); change(() => ({ instances:a.instances, selected:0, conditions:a.conditions, emptyConfirmed:!a.instances.length }));
      setCompare(true); setError("");
    } catch (e) { setError(e.message); }
  }
  function save() {
    setError("");
    try {
      if (!ready || !reviewed) throw new Error("Review the annotation and confirm independence first.");
      const record=makeRealAnnotation(entry,image.width,image.height,draft.instances,
        { id:actor, role, independent:true, reviewed:true },draft.emptyConfirmed,draft.conditions);
      const output=role === "adjudicator" ? reviewRealAnnotations(...pair.records,entry,record).final : record;
      download(output,entry.id+"-"+role+".json"); onSubmit(output); setReviewed(false);
    } catch (e) { setError(e.message); }
  }
  const match=pair?.agreement.instances.matches.find(m => m.i === draft.selected);
  const layers=compare && pair ? comparison === "damage" ? [{mask:pair.first.damage},{mask:pair.second.damage}]
    : comparison === "leaf" ? [{mask:pair.first.instances[draft.selected]?.mask},
      {mask:match ? pair.second.instances[match.j]?.mask : null}]
      : [{mask:pair.first.union},{mask:pair.second.union}] : draft.instances;
  return <section className="vision-pane">
    <h4>Leaf annotation · {entry.id}</h4>
    <p>Mark each visible leaf separately. Damage marks stay within its leaf. Exclude hidden tissue and background.</p>
    {role === "annotator" ? <label>Resume own annotation<input type="file" accept=".json" disabled={!validId(actor)}
      onChange={e => { const f=e.target.files[0]; e.target.value=""; if(f) void resume(f); }} /></label>
      : <label>Open two blind annotations<input type="file" multiple accept=".json" disabled={!validId(actor)}
        onChange={e => { const files=Array.from(e.target.files); e.target.value=""; void openPair(files); }} /></label>}
    {pair && <p>Agreement · foreground IoU {pct(pair.agreement.foreground.iou)} · damage IoU {pct(pair.agreement.damage.iou)} · {pair.agreement.instances.matched} matched leaves</p>}
    <div className="vision-tools">
      <button type="button" onClick={() => { setCompare(false); setView("original"); }}>Original</button>
      <button type="button" onClick={() => { setCompare(false); setView("overlay"); }}>Leaf overlay</button>
      {pair && <button type="button" onClick={() => setCompare(true)}>Compare reviewers</button>}
    </div>
    {compare && <>
      <label>Compare layers<select value={comparison} onChange={e => setComparison(e.target.value)}>
        <option value="foreground">All leaves</option><option value="damage">Visible damage</option><option value="leaf">Selected leaf</option>
      </select></label>
      <p>Green is agreement, red is first only, blue is second only. Selected leaf comparison uses the closest matched region.</p>
    </>}
    <CanvasView image={image} layers={layers} selected={draft.selected} mode={compare ? "annotations" : view}
      events={{ tabIndex:0, onPointerDown:down, onPointerMove:move, onPointerUp:end, onPointerCancel:end, onKeyDown:key }} />
    <div className="vision-tools">
      <button type="button" disabled={!ready} onClick={add}>Add leaf region</button>
      <button type="button" disabled={!ready || !draft.instances[draft.selected] || draft.instances[draft.selected].mask.some(Boolean)}
        onClick={() => { snapshot(); change(d => ({ ...d, instances:d.instances.filter((_,i) => i !== d.selected), selected:0 })); }}>Remove empty region</button>
      <button type="button" disabled={!ready} onClick={() => { const prev=undo.current.pop(); if(prev) change(() => prev); }}>Undo</button>
    </div>
    <label>Leaf region<select value={draft.instances.length ? draft.selected : ""} onChange={e => change(d => ({ ...d, selected:Number(e.target.value) }))}>
      {!draft.instances.length && <option value="">No leaf regions</option>}
      {draft.instances.map((l,i) => <option key={l.id} value={i}>{l.id}</option>)}</select></label>
    <div className="vision-tools">{[["leaf","Paint leaf"],["erase-leaf","Erase leaf"],["damage","Paint damage"],["erase-damage","Erase damage"]].map(([v,label]) =>
      <button type="button" key={v} aria-pressed={tool === v} onClick={() => setTool(v)}>{label}</button>)}</div>
    <label>Brush radius<input type="range" min="1" max="40" value={radius} onChange={e => setRadius(Number(e.target.value))} /></label>
    <details><summary>Image conditions</summary>
      {Object.entries(REAL_CONDITIONS).map(([key,values]) => <label key={key}>{key}<select value={draft.conditions[key]}
        onChange={e => change(d => ({ ...d, conditions:{ ...d.conditions,[key]:e.target.value } }))}>
        {values.map(v => <option key={v} value={v}>{v}</option>)}</select></label>)}
    </details>
    <label><input type="checkbox" checked={draft.emptyConfirmed} onChange={e => change(d => ({ ...d, emptyConfirmed:e.target.checked }))} />
      No visible leaves in this image</label>
    <label><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} />
      {role === "annotator" ? "I independently reviewed the whole image without predictions or other annotations." : "I reviewed both annotations and adjudicated the entire image."}</label>
    <button type="button" disabled={!ready || !reviewed} onClick={save}>Download {role === "annotator" ? "blind annotation" : "adjudicated final"}</button>
    {error && <p role="alert">{error}</p>}
  </section>;
}

export default function RealDatasetDesk() {
  const [registry,setRegistry]=useState(null), [files,setFiles]=useState({}), [selected,setSelected]=useState("");
  const [split,setSplit]=useState("all"), [status,setStatus]=useState("all"), [search,setSearch]=useState("");
  const [actor,setActor]=useState(""), [role,setRole]=useState("annotator"), [drafts,setDrafts]=useState({});
  const [submissions,setSubmissions]=useState({}), [imageState,setImageState]=useState(null), [error,setError]=useState("");
  const [scores,setScores]=useState(null), [evaluationView,setEvaluationView]=useState("comparison");
  const [failures,setFailures]=useState(false);
  const entry=registry?.cases.find(c => c.id === selected);
  const image=imageState?.id === selected ? imageState.data : null;
  const draftKey=selected+":"+role+":"+actor.toLowerCase();
  const draft=drafts[draftKey] || (entry ? fresh(entry.conditions) : null);
  function update(fn) {
    setDrafts(previous => ({ ...previous, [draftKey]:fn(previous[draftKey] || fresh(entry.conditions)) }));
  }
  function addSubmission(record) {
    setSubmissions(previous => {
      const id=record.imageId, current=previous[id] || { annotations:[], final:null };
      const next=record.format === REAL_FINAL ? { ...current, final:record }
        : { ...current, annotations:[...current.annotations.filter(a => a.annotation.id.toLowerCase() !== record.annotation.id.toLowerCase()),record] };
      return { ...previous,[id]:next };
    });
  }
  function annotationStatus(id) {
    const s=submissions[id]; return s?.final ? "adjudicated" : s?.annotations.length >= 2 ? "two reviews" : s?.annotations.length ? "one review" : "unannotated";
  }
  async function openFolder(list) {
    setError("");
    try {
      const all=Array.from(list), manifests=all.filter(f => f.webkitRelativePath?.endsWith("/manifest.json"));
      if (manifests.length !== 1) throw new Error("Select the real-v2-2 folder containing one manifest.json.");
      const manifest=manifests[0], base=manifest.webkitRelativePath.slice(0,-"manifest.json".length);
      const data=await json(manifest); validateRegistry(data);
      const byPath=new Map(all.map(f => [f.webkitRelativePath,f]));
      const mapped=Object.fromEntries(data.cases.map(c => [c.id,byPath.get(base+c.file)]));
      if (Object.values(mapped).some(f => !f)) throw new Error("The folder is missing registered images.");
      if ((Object.keys(drafts).length || Object.keys(submissions).length) &&
          !window.confirm("Opening another dataset clears this session's local drafts and reviews. Continue?")) return;
      setRegistry(data); setFiles(mapped); setImageState(null); setSelected(data.cases[0]?.id || "");
      setDrafts({}); setSubmissions({}); setScores(null); setSplit("all"); setStatus("all");
    } catch (e) { setError(e.message); }
  }
  useEffect(() => {
    let active=true;
    if (!entry || !files[entry.id]) return;
    verifiedImage(files[entry.id],entry).then(data => { if (active) setImageState({ id:entry.id,data }); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active=false; };
  }, [entry,files]);
  async function importReviews(list) {
    setError("");
    try {
      const records=await Promise.all(Array.from(list).map(json));
      for (const record of records) {
        const target=registry.cases.find(c => c.id === record.imageId);
        if (!target) throw new Error("Annotation image is not in this registry.");
        if (record.format === REAL_FINAL) readRealFinal(record,target);
        else if (record.format === REAL_ANNOTATION && record.annotation?.role === "annotator") readRealAnnotation(record,target);
        else throw new Error("Choose blind annotations or adjudicated finals.");
      }
      records.forEach(addSubmission); setScores(null);
    } catch (e) { setError(e.message); }
  }
  async function evaluate() {
    setError("");
    try {
      const result=[];
      for (const c of registry.cases.filter(c => c.split === "final" && submissions[c.id]?.final)) {
        const final=submissions[c.id].final, truth=readRealFinal(final,c), img=await verifiedImage(files[c.id],c);
        if (truth.width !== img.width || truth.height !== img.height) throw new Error("Annotation dimensions differ: "+c.id);
        const prediction=segmentLeaves(img.rgba,img.width,img.height);
        result.push({ id:c.id, conditions:truth.conditions, review:prediction.review,
          metrics:maskMetrics(prediction.mask,truth.union), predictedRegions:prediction.regions.length, annotatedLeaves:truth.instances.length });
      }
      setScores(result);
    } catch (e) { setError(e.message); }
  }
  const preview=useMemo(() => {
    if (!scores?.some(s => s.id === selected) || !image || !submissions[selected]?.final) return null;
    const truth=readRealFinal(submissions[selected].final,entry);
    return { truth:truth.union, prediction:segmentLeaves(image.rgba,image.width,image.height).mask };
  }, [scores,selected,image,submissions,entry]);
  const visible=registry?.cases.filter(c => (split === "all" || c.split === split) &&
    (status === "all" || annotationStatus(c.id) === status) &&
    (!failures || scores?.some(s => s.id === c.id && s.metrics.iou != null && s.metrics.iou < .5)) &&
    (c.id+" "+c.species+" "+c.sourceLabel).toLowerCase().includes(search.toLowerCase())) || [];
  const scored=scores?.find(s => s.id === selected);
  const summary=useMemo(() => scores ? summarizeRealScores(scores) : null, [scores]);
  function exportReport() {
    download({ format:"plant-vision-real-evaluation-v1", detector:"color-components-v2", split:"final",
      sourceRevision:registry.sourceRevision, summary:summarizeRealScores(scores), cases:scores }, "plant-vision-final-report.json");
  }
  return <section className="vision-workspace">
    <h4>Real-photo dataset</h4>
    <p>Open the local dataset folder to browse source photos, annotate visible leaves and review final results. Files stay in this browser session.</p>
    <label>Open real dataset folder<input type="file" multiple ref={el => { if(el) el.setAttribute("webkitdirectory",""); }}
      onChange={e => { const list=Array.from(e.target.files); e.target.value=""; void openFolder(list); }} /></label>
    {error && <p role="alert">{error}</p>}
    {registry && <>
      <section className="vision-results">
        <h5>Dataset coverage</h5>
        <p>{registry.cases.length} photos · {new Set(registry.cases.map(c => c.species)).size} source-labeled species</p>
        <p>{SPLITS.map(s => s+" "+registry.cases.filter(c => c.split === s).length).join(" · ")}</p>
        <p>{["unannotated","one review","two reviews","adjudicated"].map(s => s+" "+registry.cases.filter(c => annotationStatus(c.id) === s).length).join(" · ")}</p>
        <p>Condition labels are unknown until reviewed. Source health labels are not segmentation annotations.</p>
      </section>
      <label>Import annotation files<input type="file" multiple accept=".json" onChange={e => {
        const list=Array.from(e.target.files); e.target.value=""; void importReviews(list);
      }} /></label>
      <div className="vision-grid">
        <section className="vision-pane">
          <h5>Dataset browser</h5>
          <label>Search images<input value={search} onChange={e => setSearch(e.target.value)} /></label>
          <label>Dataset split<select value={split} onChange={e => setSplit(e.target.value)}>
            <option value="all">All splits</option>{SPLITS.map(s => <option key={s}>{s}</option>)}</select></label>
          <label>Annotation status<select value={status} onChange={e => setStatus(e.target.value)}>
            {["all","unannotated","one review","two reviews","adjudicated"].map(s => <option key={s}>{s}</option>)}</select></label>
          <label>Dataset image<select value={visible.some(c => c.id === selected) ? selected : ""} onChange={e => { setSelected(e.target.value); setError(""); }}>
            <option value="" disabled>Choose image</option>{visible.map(c => <option key={c.id} value={c.id}>{c.species} · {c.id} · {annotationStatus(c.id)}</option>)}</select></label>
          {entry && image && <>
            <CanvasView image={image} layers={[]} selected={0} mode="original" />
            <p>{entry.species} · {entry.sourceLabel} · {entry.split} · {image.width} × {image.height}</p>
            <p>{entry.attribution} · {entry.license}</p>
            <a href={entry.source} target="_blank" rel="noreferrer">Source photograph</a>
          </>}
          <label>Annotation role<select value={role} onChange={e => setRole(e.target.value)}>
            <option value="annotator">Blind annotator</option><option value="adjudicator">Adjudicator</option></select></label>
          <label>Annotator ID<input value={actor} onChange={e => setActor(e.target.value)} placeholder="Pseudonymous ID" /></label>
        </section>
        {entry && image && <RegionEditor key={draftKey} entry={entry} image={image} draft={draft} update={update}
          actor={actor} role={role} onSubmit={addSubmission} />}
      </div>
      <section className="vision-pane">
        <h5>Held-out evaluation</h5>
        <p>Only adjudicated final-split annotations are scored. Keep final results separate from development and do not tune against them.</p>
        <button type="button" disabled={!registry.cases.some(c => c.split === "final" && submissions[c.id]?.final)}
          onClick={() => void evaluate()}>Evaluate held-out finals</button>
        {scores && <>
          <p>{scores.length} scored · mean IoU {pct(summary.iou.mean)} · median IoU {pct(summary.iou.median)} · failure rate {pct(summary.failureRate)}</p>
          <label><input type="checkbox" checked={failures} onChange={e => setFailures(e.target.checked)} /> Filter browser to failure cases</label>
          <details><summary>Category and review results</summary>
            {Object.entries(summary.categories).map(([key,groups]) => <div key={key}><strong>{key}</strong>
              <ul>{Object.entries(groups).map(([value,g]) => <li key={value}>{value} · {g.count} · mean IoU {pct(g.iou.mean)}</li>)}</ul></div>)}
            <p>Review priority is uncalibrated.</p>
            <ul>{Object.entries(summary.review).map(([key,g]) => <li key={key}>{key} · {g.count} · mean IoU {pct(g.iou.mean)}</li>)}</ul>
          </details>
          <button type="button" onClick={exportReport}>Export evaluation report</button>
          {scored && preview && <>
            <p>Selected · IoU {pct(scored.metrics.iou)} · Dice {pct(scored.metrics.dice)} · precision {pct(scored.metrics.precision)} · recall {pct(scored.metrics.recall)}</p>
            <label>Evaluation view<select value={evaluationView} onChange={e => setEvaluationView(e.target.value)}>
              <option value="comparison">Comparison</option><option value="truth">Ground truth</option><option value="prediction">Prediction</option></select></label>
            <CanvasView image={image} selected={0} mode={evaluationView === "comparison" ? "annotations" : "overlay"}
              layers={evaluationView === "comparison" ? [{mask:preview.truth},{mask:preview.prediction}]
                : [{mask:evaluationView === "truth" ? preview.truth : preview.prediction}]} />
            <p>Comparison uses green for agreement, red for truth only and blue for prediction only.</p>
          </>}
        </>}
      </section>
    </>}
  </section>;
}
