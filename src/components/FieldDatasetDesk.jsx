import { useEffect, useMemo, useRef, useState } from "react";
import "./FieldDatasetDesk.css";
import { FIELD_CONDITIONS, FIELD_ROLES, emptyFieldConditions, encodeFieldLayers, fieldWorkflow,
  makeBlindFieldEvent, makeFieldAssignment, makeFieldEvent, paintField, scoreFieldApproved,
  summarizeFieldScores, validateFieldAssignment, validateFieldSplitLock } from "../services/fieldValidation";

const roles=["coordinator",...FIELD_ROLES];
const pct=n=>n==null ? "—" : (n*100).toFixed(1)+"%";
const blankRoles=()=>Object.fromEntries(FIELD_ROLES.map(r=>[r,""]));
const noEvents=[];
const blankDraft=()=>({instances:[],selected:0,emptyConfirmed:false,conditions:emptyFieldConditions(),
  notes:"",confidence:"low",checks:{wholeImage:false,boundaries:false,damage:false},resolved:false,confirmed:false,decision:"approve"});
function download(data,name) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:"application/json"}));
  const a=document.createElement("a"); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function json(file) {
  if(!file || file.size>100*1024*1024) throw new Error("Choose a field JSON file under 100 MB.");
  return JSON.parse(await file.text());
}
async function loadImage(file,entry) {
  if(!file) throw new Error("The registered image is missing.");
  const bytes=await file.arrayBuffer(), hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),
    b=>b.toString(16).padStart(2,"0")).join("");
  if(hash!==entry.sha256) throw new Error("Image hash does not match the registry.");
  const bitmap=await createImageBitmap(new Blob([bytes]));
  try {
    if(bitmap.width!==entry.width || bitmap.height!==entry.height) throw new Error("Image dimensions do not match.");
    const width=entry.annotationWidth,height=entry.annotationHeight, canvas=document.createElement("canvas");
    canvas.width=width; canvas.height=height;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    if(!ctx) throw new Error("Canvas is unavailable.");
    ctx.drawImage(bitmap,0,0,width,height);
    return {width,height,rgba:ctx.getImageData(0,0,width,height).data};
  } finally { bitmap.close(); }
}
function Canvas({image,layers=[],compare=null,prediction=null,canvasRef,events={}}) {
  const own=useRef(null),ref=canvasRef||own;
  useEffect(()=>{
    if(!image || !ref.current) return;
    const canvas=ref.current,ctx=canvas.getContext("2d"); if(!ctx) return;
    canvas.width=image.width; canvas.height=image.height;
    const pixels=new Uint8ClampedArray(image.rgba),palette=[[35,210,125],[255,187,55],[70,155,255],[180,105,245]];
    for(let p=0;p<image.width*image.height;p++) {
      let color=null;
      if(compare) {
        const a=compare[0]?.[p],b=compare[1]?.[p];
        color=a&&b ? [40,220,110] : a ? [255,85,70] : b ? [65,145,255] : null;
      } else if(prediction) {
        const a=prediction.truth[p],b=prediction.prediction[p];
        color=a&&b ? [40,220,110] : a ? [255,85,70] : b ? [65,145,255] : null;
      } else {
        const index=layers.findIndex(l=>l.mask[p]);
        if(index>=0) color=layers[index].damage[p] ? [255,75,65] : palette[index%palette.length];
      }
      if(color) for(let c=0;c<3;c++) pixels[p*4+c]=pixels[p*4+c]*.45+color[c]*.55;
    }
    ctx.putImageData(new ImageData(pixels,image.width,image.height),0,0);
  },[image,layers,compare,prediction,ref]);
  return <canvas ref={ref} aria-label="Field annotation canvas" {...events} />;
}
function Editor({entry,image,role,actor,assignment,events,packet,draft,update,onSubmit}) {
  const [tool,setTool]=useState("leaf"),[radius,setRadius]=useState(4),[view,setView]=useState("overlay"),[error,setError]=useState("");
  const canvas=useRef(null),drawing=useRef(false),previous=useRef(null),undo=useRef([]);
  const state=useMemo(()=>packet && ["first","second"].includes(role) ? null : fieldWorkflow(entry,assignment,events),
    [entry,assignment,events,packet,role]);
  const editable=["first","second","adjudicator"].includes(role);
  const layers=editable ? draft.instances : state?.adjudication?.layers.instances || [];
  const compare=["adjudicator","approver"].includes(role) && view==="compare" ? [state.first.layers.union,state.second.layers.union] : null;
  const visibleLayers=view==="original" || compare ? [] : layers;
  function change(fn) { update(d=>({...fn(d),checks:{wholeImage:false,boundaries:false,damage:false},confirmed:false})); }
  function snapshot() { undo.current.push(draft); if(undo.current.length>20) undo.current.shift(); }
  function add() {
    if(draft.instances.length>=64) return;
    snapshot(); change(d=>{
      let n=1; while(d.instances.some(l=>l.id==="leaf-"+n)) n++;
      const size=image.width*image.height;
      return {...d,selected:d.instances.length,emptyConfirmed:false,instances:[...d.instances,
        {id:"leaf-"+n,mask:new Uint8Array(size),damage:new Uint8Array(size)}]};
    }); setView("overlay");
  }
  function remove() {
    snapshot(); change(d=>({...d,instances:d.instances.filter((_,i)=>i!==d.selected),selected:Math.max(0,d.selected-1)}));
  }
  function point(e) {
    const r=canvas.current.getBoundingClientRect();
    return {x:Math.max(0,Math.min(image.width-1,Math.floor((e.clientX-r.left)*image.width/r.width))),
      y:Math.max(0,Math.min(image.height-1,Math.floor((e.clientY-r.top)*image.height/r.height)))};
  }
  function paint(p) {
    const from=previous.current||p; previous.current=p;
    change(d=>{
      const current=d.instances[d.selected]; if(!current) return d;
      const erase=tool==="erase" || tool==="damage erase", damage=tool.startsWith("damage");
      const next=paintField(damage ? current.damage : current.mask,image.width,image.height,from,p,radius,erase ? 0 : 1);
      const mask=damage ? current.mask : next, marked=damage ? next : current.damage.slice();
      // Damage must remain inside the selected visible leaf.
      for(let i=0;i<mask.length;i++) {
        if(!damage && mask[i] && d.instances.some((l,j)=>j!==d.selected && l.mask[i])) mask[i]=current.mask[i];
        if(!mask[i]) marked[i]=0;
      }
      const instances=d.instances.slice(); instances[d.selected]={...current,mask,damage:marked};
      return {...d,instances};
    });
  }
  const handlers=editable && view==="overlay" ? {
    onPointerDown:e=>{if(!draft.instances.length) return; e.currentTarget.setPointerCapture(e.pointerId);
      snapshot(); drawing.current=true; previous.current=null; paint(point(e));},
    onPointerMove:e=>{if(drawing.current) paint(point(e));},
    onPointerUp:()=>{drawing.current=false;previous.current=null;},
    onPointerCancel:()=>{drawing.current=false;previous.current=null;}
  } : {};
  function submit(e) {
    e.preventDefault(); setError("");
    try {
      const data={notes:draft.notes,confidence:draft.confidence,conditions:draft.conditions,
        width:image.width,height:image.height,instances:encodeFieldLayers(draft.instances),
        emptyConfirmed:draft.emptyConfirmed,checks:draft.checks,resolved:draft.resolved,
        decision:draft.decision,confirmed:draft.confirmed};
      const event=packet && ["first","second"].includes(role) ? makeBlindFieldEvent(entry,assignment,role,actor,data) :
        makeFieldEvent(entry,assignment,events,role,actor,data);
      onSubmit(event);
    } catch(err) {setError(err.message);}
  }
  return <section className="vision-pane">
    <h4>{entry.id} · {role}</h4>
    <p>Visible pixels only. Exclude holes and background. Mark each leaf separately and paint visible damage inside it.</p>
    <div className="vision-tools">
      {["original","overlay",...(["adjudicator","approver"].includes(role) ? ["compare"] : [])].map(v=><button type="button" key={v}
        aria-pressed={view===v} onClick={()=>setView(v)}>{v}</button>)}
    </div>
    {compare && <p>Green shows agreement, red first review only, blue second review only.</p>}
    {["adjudicator","approver"].includes(role) && <details><summary>Independent review notes</summary>
      {[state.first,state.second].map(r=><p key={r.event.eventId}>{r.event.role} · {r.event.confidence} · {r.event.notes}</p>)}
      <p>Foreground IoU {pct(state.agreement.foreground.iou)} · damage IoU {pct(state.agreement.damage.iou)}</p>
    </details>}
    <Canvas image={image} layers={visibleLayers} compare={compare} canvasRef={canvas} events={handlers} />
    {editable && <>
      <div className="vision-tools">
        <button type="button" onClick={add}>Add leaf</button>
        <button type="button" disabled={!draft.instances.length} onClick={remove}>Remove selected leaf</button>
        <button type="button" onClick={()=>{const d=undo.current.pop(); if(d) update(()=>d);}}>Undo</button>
      </div>
      <label>Selected leaf<select value={draft.instances.length ? draft.selected : ""} onChange={e=>update(d=>({...d,selected:Number(e.target.value)}))}>
        {!draft.instances.length && <option value="">No leaves</option>}
        {draft.instances.map((l,i)=><option key={l.id} value={i}>{l.id}</option>)}
      </select></label>
      <label>Brush<select value={tool} onChange={e=>{setTool(e.target.value);setView("overlay");}}>
        {["leaf","erase","damage","damage erase"].map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Brush radius<input type="range" min="1" max="40" value={radius} onChange={e=>setRadius(Number(e.target.value))} /></label>
      {!draft.instances.length && <label><input type="checkbox" checked={draft.emptyConfirmed}
        onChange={e=>update(d=>({...d,emptyConfirmed:e.target.checked}))} /> I confirm no visible leaves.</label>}
    </>}
    {role==="approver" && state?.agreement && <p>Reviewer foreground IoU {pct(state.agreement.foreground.iou)} ·
      matched leaves {state.agreement.matchedLeaves} · {state.agreement.disputed ? "Disagreement flagged" : "No threshold disagreement"}</p>}
    <form className="vision-form" onSubmit={submit}>
      {editable && <>
        {Object.entries(FIELD_CONDITIONS).map(([k,values])=><label key={k}>{k}<select aria-label={k} value={draft.conditions[k]}
          onChange={e=>update(d=>({...d,conditions:{...d.conditions,[k]:e.target.value}}))}>
          {values.map(v=><option key={v}>{v}</option>)}</select></label>)}
        {Object.entries({wholeImage:"I inspected the entire image.",boundaries:"I checked leaf boundaries and missing or overlapping regions.",
          damage:"I checked visible damage regions."}).map(([k,label])=><label key={k}><input type="checkbox" required checked={draft.checks[k]}
            onChange={e=>update(d=>({...d,checks:{...d.checks,[k]:e.target.checked}}))} /> {label}</label>)}
      </>}
      {role==="adjudicator" && <label><input type="checkbox" required checked={draft.resolved}
        onChange={e=>update(d=>({...d,resolved:e.target.checked}))} /> I resolved the independent reviews.</label>}
      {role==="approver" && <>
        <label>Decision<select value={draft.decision} onChange={e=>update(d=>({...d,decision:e.target.value}))}>
          <option value="approve">Approve final annotation</option><option value="dispute">Return for adjudication</option></select></label>
        <label><input type="checkbox" required checked={draft.confirmed} onChange={e=>update(d=>({...d,confirmed:e.target.checked}))} />
          I independently reviewed the final annotation and made this decision.</label>
      </>}
      <label>Annotation confidence<select value={draft.confidence} onChange={e=>update(d=>({...d,confidence:e.target.value}))}>
        {["low","medium","high"].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Reviewer notes<textarea required maxLength="2000" value={draft.notes} onChange={e=>update(d=>({...d,notes:e.target.value}))} /></label>
      <button type="submit">Submit {role} review</button>
      {error && <p role="alert">{error}</p>}
    </form>
  </section>;
}

const bundleFormat="plant-vision-field-workspace-v1", packetFormat="plant-vision-field-packet-v1";
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const eventList=(events,id)=>events[id] || [];
function mergeRecords(cases,previous,incoming) {
  const assignments={...previous.assignments},events={...previous.events};
  const lookup=new Map(cases.map(c=>[c.id,c]));
  for(const a of incoming.assignments || []) {
    const entry=lookup.get(a.imageId); if(!entry) throw new Error("Assignment is outside this registry.");
    validateFieldAssignment(a,entry);
    if(assignments[entry.id] && !equal(assignments[entry.id],a)) throw new Error("Conflicting assignment for "+entry.id);
    assignments[entry.id]=a;
  }
  for(const event of incoming.events || []) {
    const entry=lookup.get(event.imageId),assignment=assignments[event.imageId];
    if(!entry || !assignment) throw new Error("Import the matching assignment first.");
    const list=eventList(events,entry.id),old=list.find(e=>e.eventId===event.eventId);
    if(old) {if(!equal(old,event)) throw new Error("Conflicting review event."); continue;}
    const next=[...list,event]; fieldWorkflow(entry,assignment,next); events[entry.id]=next;
  }
  return {assignments,events};
}
function allowed(role,state) {
  if(role==="first") return state.status==="unannotated";
  if(role==="second") return state.status==="first review complete";
  if(role==="adjudicator") return !!state.second && (!state.adjudication || state.approval?.event.decision==="dispute");
  if(role==="approver") return state.status==="adjudicated";
  return role==="evaluator" && state.status==="approved";
}
function packetFor(entry,assignment,events,role) {
  const state=fieldWorkflow(entry,assignment,events);
  if(!allowed(role,state)) throw new Error("This review is not ready.");
  return {format:packetFormat,imageId:entry.id,role,assignment,
    events:["first","second"].includes(role) ? [] : events};
}
function AssignmentForm({entry,assignment,onAssign,onPacket}) {
  const [values,setValues]=useState(blankRoles),[error,setError]=useState("");
  return <section className="vision-pane">
    <h4>Assignment · {entry.id}</h4>
    {assignment ? <>
      <p>Assignments are fixed once issued. Use a separate ID for each independent role.</p>
      {FIELD_ROLES.map(role=><p key={role}>{role} · {assignment.roles[role]}</p>)}
      <div className="vision-tools">{FIELD_ROLES.map(role=><button type="button" key={role} onClick={()=>{
        try {onPacket(role);setError("");} catch(e) {setError(e.message);}
      }}>Download {role} packet</button>)}</div>
    </> : <form className="vision-form" onSubmit={e=>{
      e.preventDefault(); try {onAssign(makeFieldAssignment(entry,values));setError("");} catch(err) {setError(err.message);}
    }}>
      {FIELD_ROLES.map(role=><label key={role}>{role} reviewer ID<input required pattern="[a-zA-Z0-9_-]{2,64}"
        value={values[role]} onChange={e=>setValues(v=>({...v,[role]:e.target.value}))} /></label>)}
      <button type="submit">Save assignment</button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
function Gallery({cases,files,role,selected,status,onChoose}) {
  const [page,setPage]=useState(0),[thumbs,setThumbs]=useState({});
  const size=12, pageCount=Math.max(1,Math.ceil(cases.length/size)), index=Math.min(page,pageCount-1);
  const items=cases.slice(index*size,(index+1)*size);
  const previewIds=items.filter(c=>role!=="coordinator" || c.split!=="final").map(c=>c.id).join(",");
  useEffect(()=>{
    let active=true; const urls=[];
    async function load() {
      const next={};
      for(const id of previewIds.split(",").filter(Boolean)) {
        const file=files.get(id),entry=cases.find(c=>c.id===id);
        if(!file || !entry) continue;
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())),
          b=>b.toString(16).padStart(2,"0")).join("");
        if(!active) return;
        if(hash!==entry.sha256) continue;
        const url=URL.createObjectURL(file); urls.push(url); next[id]=url;
      }
      if(active) setThumbs(next);
    }
    void load().catch(()=>{});
    return ()=>{active=false;urls.forEach(url=>URL.revokeObjectURL(url));};
    // The ID list changes when the page, role or filtered cases change.
  },[previewIds,files,cases]);
  return <section aria-label="Field photo gallery">
    <h4>Photo gallery</h4>
    <div className="field-gallery">
      {items.map(c=><button type="button" key={c.id} aria-pressed={selected===c.id} onClick={()=>onChoose(c.id)}>
        {thumbs[c.id] && previewIds.split(",").includes(c.id) ? <img src={thumbs[c.id]} alt="" /> :
          <span className="field-placeholder">{c.split==="final" ? "Held-out photo" : "Photo preview"}</span>}
        <strong>{c.id}</strong><span>{c.species}</span><small>{c.split} · {status(c)}</small>
      </button>)}
    </div>
    <div className="vision-tools">
      <button type="button" disabled={!index} onClick={()=>setPage(index-1)}>Previous photos</button>
      <span>Page {index+1} of {pageCount}</span>
      <button type="button" disabled={index+1>=pageCount} onClick={()=>setPage(index+1)}>Next photos</button>
    </div>
  </section>;
}
function Evaluation({entry,image,assignment,events,actor,onScore,score}) {
  const [revision,setRevision]=useState(""),[frozen,setFrozen]=useState(false),[error,setError]=useState("");
  return <section className="vision-pane">
    <h4>Approved evaluation · {entry.id}</h4>
    <p>Final evaluation results must remain outside model tuning. Record the frozen protocol revision before scoring.</p>
    <form className="vision-form" onSubmit={e=>{
      e.preventDefault(); try {onScore(scoreFieldApproved(entry,assignment,events,actor,image.rgba,{revision,frozen}));setError("");}
      catch(err) {setError(err.message);}
    }}>
      <label>Frozen protocol revision<input required pattern="[a-zA-Z0-9_-]{2,64}" value={revision} onChange={e=>setRevision(e.target.value)} /></label>
      <label><input type="checkbox" required checked={frozen} onChange={e=>setFrozen(e.target.checked)} /> I confirm the detector and protocol were frozen before this evaluation.</label>
      <button type="submit">Run approved evaluation</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {score && <>
      <div className="vision-grid">
        <figure><figcaption>Original</figcaption><Canvas image={image} /></figure>
        <figure><figcaption>Ground truth and prediction</figcaption><Canvas image={image} prediction={score} /></figure>
      </div>
      <p>Green is agreement, red truth only, blue prediction only.</p>
      <p>IoU {pct(score.metrics.iou)} · Dice {pct(score.metrics.dice)} · Precision {pct(score.metrics.precision)} · Recall {pct(score.metrics.recall)}</p>
      <p>Review priority {score.reviewPriority} is a heuristic, not a calibrated probability.</p>
    </>}
  </section>;
}
export default function FieldDatasetDesk() {
  const [cases,setCases]=useState([]),[files,setFiles]=useState(new Map()),[records,setRecords]=useState({assignments:{},events:{}});
  const [role,setRole]=useState("coordinator"),[actor,setActor]=useState(""),[packet,setPacket]=useState(null);
  const [selected,setSelected]=useState(""),[split,setSplit]=useState("all"),[filter,setFilter]=useState("all");
  const [image,setImage]=useState(null),[error,setError]=useState(""),[message,setMessage]=useState("");
  const [drafts,setDrafts]=useState({}),[scores,setScores]=useState([]),[done,setDone]=useState(false);
  const loadToken=useRef(0);
  const states=useMemo(()=>Object.fromEntries(cases.filter(c=>records.assignments[c.id]).map(c=>
    [c.id,fieldWorkflow(c,records.assignments[c.id],eventList(records.events,c.id))])),[cases,records]);
  const status=c=>states[c.id]?.status || "unannotated";
  const visible=cases.filter(c=>(split==="all" || c.split===split) && (filter==="all" || status(c)===filter) &&
    (role==="coordinator" || (records.assignments[c.id]?.roles[role]?.toLowerCase()===actor.toLowerCase() &&
      (packet ? packet.imageId===c.id : allowed(role,states[c.id])))));
  const entry=visible.find(c=>c.id===selected),assignment=entry && records.assignments[entry.id];
  const events=entry ? records.events[entry.id] || noEvents : noEvents;
  const key=entry ? [entry.id,role,actor.toLowerCase()].join("/") : "";
  const initialDraft=()=>{
    const state=entry && states[entry.id],layers=role==="adjudicator" && (state?.adjudication?.layers || state?.first?.layers);
    return layers ? {...blankDraft(),instances:layers.instances.map(l=>({...l})),
      conditions:state.adjudication?.event.conditions || state.first.event.conditions,emptyConfirmed:!layers.instances.length} : blankDraft();
  };
  const draft=drafts[key] || initialDraft();
  const update=fn=>setDrafts(d=>({...d,[key]:fn(d[key] || initialDraft())}));
  function choose(id) {setSelected(id);setDone(false);setImage(null);setError("");setMessage("");}
  function changeRole(r) {setRole(r);setSelected("");setImage(null);setDone(false);setError("");setMessage("");}
  async function openFolder(list) {
    setError("");setMessage("");
    try {
      const all=Array.from(list), manifests=all.filter(f=>f.webkitRelativePath.endsWith("/manifest.json"));
      if(manifests.length!==1) throw new Error("Choose the field-v2-3 folder containing one manifest.json.");
      const manifest=manifests[0], root=manifest.webkitRelativePath.slice(0,-"manifest.json".length);
      const map=new Map(all.map(f=>[f.webkitRelativePath,f])), registry=await json(manifest);
      const next=validateFieldSplitLock(registry,await json(map.get(root+"split-lock.json")));
      if(next.some(c=>!map.has(root+c.file))) throw new Error("The selected folder is missing registered images.");
      if(cases.length && !equal(cases,next)) throw new Error("Export your workspace before opening a different registry.");
      setCases(next);setFiles(new Map(next.map(c=>[c.id,map.get(root+c.file)])));setSelected("");setImage(null);
      setMessage("Field registry loaded. Photos open only for assigned roles.");
    } catch(e) {setError(e.message);}
  }
  async function importFile(file) {
    if(!file) return;
    setError("");setMessage("");
    try {
      if(!cases.length) throw new Error("Open the field dataset folder first.");
      const data=await json(file);
      if(data.format===packetFormat) {
        const c=cases.find(x=>x.id===data.imageId);
        if(!c || !FIELD_ROLES.includes(data.role) || !Array.isArray(data.events)) throw new Error("Invalid role packet.");
        validateFieldAssignment(data.assignment,c);
        if(["first","second"].includes(data.role) && data.events?.length) throw new Error("Blind packets must contain no reviews.");
        if(!["first","second"].includes(data.role)) {
          const state=fieldWorkflow(c,data.assignment,data.events);
          if(!allowed(data.role,state)) throw new Error("Packet is not ready for its assigned role.");
        }
        // A packet starts a separate local session. Do not replace a working coordinator workspace.
        if(Object.keys(records.assignments).length || Object.keys(records.events).length)
          throw new Error("Open a role packet in a fresh page after exporting any coordinator work.");
        const merged=mergeRecords(cases,{assignments:{},events:{}},{assignments:[data.assignment],events:data.events});
        setRecords(merged);setPacket(data);setRole(data.role);setActor(data.assignment.roles[data.role]);
        setSplit("all");setFilter("all");setSelected(c.id);setDone(false);setImage(null);
      } else {
        if(packet) throw new Error("Import coordinator records in a fresh page.");
        const incoming=data.format===bundleFormat ? data : data.format==="plant-vision-field-event-v1" ? {events:[data]} : null;
        if(!incoming || !Array.isArray(incoming.assignments || []) || !Array.isArray(incoming.events || []))
          throw new Error("Choose a field workspace or review event.");
        setRecords(mergeRecords(cases,records,incoming));
      }
      setMessage("Field record imported.");
    } catch(e) {setError(e.message);}
  }
  useEffect(()=>{
    const token=++loadToken.current;
    if(!entry || role==="coordinator" || !assignment) return;
    let active=true;
    loadImage(files.get(entry.id),entry).then(img=>{if(active && token===loadToken.current) setImage(img);})
      .catch(e=>{if(active && token===loadToken.current) setError(e.message);});
    return ()=>{active=false;};
  },[entry,role,assignment,files]);
  function assign(a) {
    setRecords(mergeRecords(cases,records,{assignments:[a]}));setMessage("Assignment saved in this session.");
  }
  function exportPacket(r) {
    download(packetFor(entry,assignment,events,r),entry.id+"-"+r+"-packet.json");
  }
  function submitted(event) {
    if(packet) {
      download(event,event.imageId+"-"+role+"-review.json");setDone(true);
    } else {
      setRecords(mergeRecords(cases,records,{events:[event]}));setDone(true);
      download(event,event.imageId+"-"+role+"-review.json");
    }
    setDrafts(d=>{const next={...d};delete next[key];return next;});
    setMessage("Review exported. The coordinator can import the review file.");
  }
  function exportWorkspace() {
    download({format:bundleFormat,assignments:Object.values(records.assignments),events:Object.values(records.events).flat()},"field-workspace.json");
  }
  const counts=Object.fromEntries(["unannotated","first review complete","second review complete","disputed","adjudicated","approved"]
    .map(s=>[s,cases.filter(c=>status(c)===s).length]));
  const agreements=Object.values(states).map(s=>s.agreement).filter(Boolean);
  const ious=agreements.map(a=>a.foreground.iou).filter(n=>n!=null);
  const score=scores.find(s=>s.imageId===entry?.id);
  function saveScore(s) {setScores(old=>[...old.filter(x=>x.imageId!==s.imageId || x.protocol!==s.protocol),s]);}
  return <section className="vision-pane field-desk">
    <h3>Field validation · 2.3</h3>
    <p>Open the local field dataset folder. The coordinator issues separate role packets. Keep final evaluation material away from model tuning.</p>
    <label>Open field dataset folder<input type="file" webkitdirectory="" directory="" multiple onChange={e=>{
      const f=Array.from(e.target.files);e.target.value="";void openFolder(f);
    }} /></label>
    <label>Import field workspace, packet or review<input type="file" accept=".json,application/json" onChange={e=>{
      const f=e.target.files[0];e.target.value="";void importFile(f);
    }} /></label>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {!!cases.length && <>
      {!packet && <>
        <label>Workspace role<select value={role} onChange={e=>changeRole(e.target.value)}>
          {roles.map(r=><option key={r}>{r}</option>)}</select></label>
        {role!=="coordinator" && <label>Reviewer ID<input value={actor} onChange={e=>{
          setActor(e.target.value);setSelected("");setImage(null);setDone(false);
        }} /></label>}
      </>}
      <p>Role IDs are locally asserted. Share only the intended packet and image with each reviewer. This workspace does not authenticate identities.</p>
      {role==="coordinator" && <>
        <h4>Annotation progress</h4>
        <div className="vision-tools">{Object.entries(counts).map(([s,n])=><span key={s}>{s} · {n}</span>)}</div>
        <p>Paired reviews {agreements.length} · mean foreground agreement {pct(ious.length ? ious.reduce((a,b)=>a+b,0)/ious.length : null)} ·
          flagged pairs {agreements.filter(a=>a.disputed).length}</p>
        <button type="button" onClick={exportWorkspace}>Export coordinator workspace</button>
      </>}
      {!packet && <div className="vision-tools">
        <label>Split<select value={split} onChange={e=>{setSplit(e.target.value);choose("");}}>
          {["all","training","development","final"].map(v=><option key={v}>{v}</option>)}</select></label>
        <label>Status<select value={filter} onChange={e=>{setFilter(e.target.value);choose("");}}>
          {["all",...Object.keys(counts)].map(v=><option key={v}>{v}</option>)}</select></label>
      </div>}
      <label>Field dataset gallery<select value={entry?.id || ""} onChange={e=>choose(e.target.value)}>
        <option value="">Select a photograph</option>
        {visible.map(c=><option key={c.id} value={c.id}>{c.id} · {c.species} · {c.width}×{c.height} · {c.split} · {status(c)}</option>)}
      </select></label>
      <Gallery key={[role,actor,split,filter].join("/")} cases={visible} files={files} role={role}
        selected={entry?.id} status={status} onChoose={choose} />
      {entry && role!=="coordinator" && <p>Source <a href={entry.observation} target="_blank" rel="noreferrer">iNaturalist observation</a> ·
        {" "}<a href={entry.licenseUrl} target="_blank" rel="noreferrer">CC0 1.0</a> · {entry.width}×{entry.height}</p>}
      {entry && role==="coordinator" && <AssignmentForm key={entry.id} entry={entry} assignment={assignment}
        onAssign={assign} onPacket={exportPacket} />}
      {entry && role!=="coordinator" && image && !done && (role==="evaluator" ?
        <Evaluation key={key} entry={entry} image={image} assignment={assignment} events={events} actor={actor} onScore={saveScore} score={score} /> :
        <Editor key={key} entry={entry} image={image} role={role} actor={actor} assignment={assignment}
          events={events} packet={packet} draft={draft} update={update} onSubmit={submitted} />)}
      {done && <p role="status">Review submitted. Export the workspace before closing if you are coordinating.</p>}
      {!!scores.length && <section className="vision-results">
        <h4>Session evaluation summary</h4>
        <pre>{JSON.stringify(summarizeFieldScores(scores),null,2)}</pre>
        <button type="button" onClick={()=>download({format:"plant-vision-field-scores-v1",
          scores:scores.map(({truth:_truth,prediction:_prediction,...s})=>s),summary:summarizeFieldScores(scores)},"field-evaluation.json")}>Export evaluation report</button>
      </section>}
      <p>Export records before closing this page. Images and reviews remain local to this browser session.</p>
    </>}
  </section>;
}
