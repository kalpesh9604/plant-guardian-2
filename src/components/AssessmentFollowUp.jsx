import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";

function localNow() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function AssessmentFollowUp({ plantId, assessmentId, onSaved }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(localNow);
  const [changes, setChanges] = useState("");
  const [reportedSigns, setReportedSigns] = useState("");
  const [outcome, setOutcome] = useState("unknown");
  const [treatmentId, setTreatmentId] = useState("");
  const [treatments, setTreatments] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    apiRequest(`/memory/plants/${plantId}/events?category=treatments&limit=50`)
      .then(result => {
        if (!active) return;
        setTreatments(result.events.filter(item => item.record_type === "treatment_performed"));
        setCursor(result.nextCursor);
      })
      .catch(requestError => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [open, plantId]);

  async function moreTreatments() {
    try {
      const result = await apiRequest(`/memory/plants/${plantId}/events?category=treatments&limit=50&cursor=${encodeURIComponent(cursor)}`);
      setTreatments(current => [...current, ...result.events.filter(item => item.record_type === "treatment_performed")]);
      setCursor(result.nextCursor);
    } catch (requestError) { setError(requestError.message); }
  }

  async function submit(event) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("image", file);
      form.append("symptoms", JSON.stringify([...new Set(reportedSigns.split(",").map(item => item.trim()).filter(Boolean))]));
      form.append("follow_up", JSON.stringify({
        assessmentId,
        occurredAt: new Date(date).toISOString(),
        changes: changes.trim(),
        outcome,
        treatmentId: treatmentId ? Number(treatmentId) : null
      }));
      await apiRequest(`/ai/${plantId}/image-analysis`, { method: "POST", body: form });
      setOpen(false);
      setChanges("");
      setReportedSigns("");
      setFile(null);
      setTreatmentId("");
      setOutcome("unknown");
      setDate(localNow());
      onSaved?.();
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  return (
    <div className="memory-lineage">
      <button type="button" className="memory-secondary-button" aria-expanded={open}
        onClick={() => { setOpen(!open); setError(""); }} disabled={busy}>
        {open ? "Close follow-up" : "Assess again from this record"}
      </button>
      {open && <form className="memory-record-form" onSubmit={submit}>
        <p>A new photo and your observations will be sent to Gemini with the saved baseline. Enable photo assessment in Settings first.</p>
        <label>Observation date and time<input type="datetime-local" required value={date} onChange={event => setDate(event.target.value)} /></label>
        <label>Changes since this assessment<textarea required maxLength={2000} value={changes} onChange={event => setChanges(event.target.value)} /></label>
        <label>Current symptoms, separated by commas<input maxLength={1000} value={reportedSigns} onChange={event => setReportedSigns(event.target.value)} /></label>
        <label>Reported outcome<select value={outcome} onChange={event => setOutcome(event.target.value)}>
          <option value="unknown">Unknown</option><option value="improved">Improved</option>
          <option value="unchanged">Unchanged</option><option value="worsened">Worsened</option>
        </select></label>
        <label>Related performed treatment (optional)<select value={treatmentId} onChange={event => setTreatmentId(event.target.value)}>
          <option value="">None selected</option>
          {treatments.map(item => <option key={item.id} value={item.id}>{item.summary} · {item.occurred_at}</option>)}
        </select></label>
        {cursor && <button type="button" onClick={moreTreatments}>Load more treatments</button>}
        <label>Current plant photo<input type="file" accept="image/jpeg,image/png,image/webp" required onChange={event => setFile(event.target.files[0] || null)} /></label>
        <p>Reported improvement does not establish that treatment caused the change.</p>
        {error && <p role="alert" className="memory-error">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? "Assessing…" : "Save follow-up assessment"}</button>
      </form>}
    </div>
  );
}
