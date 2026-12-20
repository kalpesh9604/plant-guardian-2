import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "../services/api";
import "./PlantOnboarding.css";

const labels = {
  species: "Scientific name", commonName: "Common name", classification: "Scientific classification",
  family: "Plant family", category: "Plant category", suitability: "Indoor or outdoor suitability",
  climate: "Climate", habitat: "Native habitat", temperature: "Temperature preferences",
  humidity: "Humidity preferences", light: "Light requirements", watering: "Watering preferences",
  soil: "Soil and drainage", fertilizer: "Fertilizer", growth: "Growth characteristics", toxicity: "Toxicity"
};
function PhotoPreview({ file }) {
  const preview = useCallback(node => {
    if (!node) return undefined;
    const objectUrl = URL.createObjectURL(file);
    node.src = objectUrl;
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return <img ref={preview} alt={"Selected plant photo " + file.name} />;
}
export default function PlantOnboarding({ onClose, onManual, onSaved }) {
  const [name, setName] = useState("");
  const [files, setFiles] = useState([]);
  const [consent, setConsent] = useState(false);
  const [draft, setDraft] = useState(null);
  const [token, setToken] = useState("");
  const [values, setValues] = useState({});
  const [location, setLocation] = useState("");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const speech = useRef(null);
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  useEffect(() => () => speech.current?.abort(), []);
  useEffect(() => {
    function handleKey(event) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [busy, onClose]);
  function changeFiles(list) {
    const next = [...files, ...Array.from(list || [])];
    if (next.length > 3 || next.some(f => !["image/jpeg", "image/png", "image/webp"].includes(f.type) || f.size > 5 * 1024 * 1024)) {
      setError("Choose up to three JPG, PNG or WEBP photos, each at most 5 MB."); return;
    }
    setFiles(next); setDraft(null); setConsent(false); setError("");
  }
  function voice() {
    if (!SpeechRecognition) return;
    speech.current?.abort();
    const recognition = new SpeechRecognition();
    speech.current = recognition;
    recognition.lang = navigator.language || "en-US";
    recognition.onresult = e => { setName(e.results[0][0].transcript.slice(0, 120)); setDraft(null); };
    recognition.onerror = () => setError("Voice input was unavailable. Type the name instead.");
    try { recognition.start(); } catch { setError("Voice input could not start."); }
  }
  async function suggest(mode) {
    setBusy(true); setError("");
    try {
      const data = new FormData();
      data.append("name", name.trim()); data.append("mode", mode);
      data.append("consent", String(consent));
      files.forEach(file => data.append("photos", file));
      const result = await apiRequest("/onboarding/suggest", { method: "POST", body: data });
      setDraft(result.draft); setToken(result.draftToken); setValues(result.draft.values);
      if (!name.trim() && result.draft.values.commonName) setName(result.draft.values.commonName);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function save(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const data = new FormData();
      data.append("payload", JSON.stringify({ confirmed: true, draftToken: token, name: name.trim(),
        values, location, wateringDays: days }));
      files.forEach(file => data.append("photos", file));
      const result = await apiRequest("/onboarding/confirm", { method: "POST", body: data });
      onSaved(result.plant);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
    <section className="modal onboarding-modal" role="dialog" aria-modal="true" aria-labelledby="onboarding-title"
      onClick={e => e.stopPropagation()}>
      <h2 id="onboarding-title">Add a plant</h2>
      <p>Start with a name or photos. Review the suggested profile before saving.</p>
      {error && <p role="alert">{error}</p>}
      {!draft ? <div className="onboarding-fields">
        <label>Plant name or nickname<input value={name} maxLength={120} onChange={e => setName(e.target.value)} /></label>
        {SpeechRecognition && <><p>Voice recognition may use your browser’s online speech service.</p>
          <button type="button" onClick={voice}>Use browser voice input</button></>}
        <label>Plant or label photos<input type="file" accept="image/jpeg,image/png,image/webp" multiple
          onChange={e => { changeFiles(e.target.files); e.target.value = ""; }} /></label>
        <label>Capture a photo<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
          onChange={e => { changeFiles(e.target.files); e.target.value = ""; }} /></label>
        <div className="onboarding-photos">{files.map((file, i) => <div key={i}><PhotoPreview file={file} />
          <button type="button" onClick={() => { setFiles(files.filter((_, j) => i !== j)); setConsent(false); }}>Remove photo {i + 1}</button>
        </div>)}</div>
        {files.length > 0 && <label className="onboarding-consent"><input type="checkbox" checked={consent}
          onChange={e => setConsent(e.target.checked)} /> I authorize sending these photos and the name to Google Gemini for identification. Provider usage may incur charges. Enable photo assessment in Settings first.</label>}
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={onManual}>Enter manually</button>
          <button type="button" disabled={busy || !name.trim()} onClick={() => suggest("local")}>Look up name locally</button>
          {files.length > 0 && <button type="button" disabled={busy || !consent} onClick={() => suggest("photo")}>Identify photos</button>}
        </div>
      </div> : <form onSubmit={save} className="onboarding-fields">
        <p>{draft.confidence == null ? "Identification confidence unknown." : `AI confidence estimate · ${Math.round(draft.confidence * 100)}%. This is uncalibrated.`}</p>
        {draft.evidence && <p>Visible evidence · {draft.evidence}</p>}
        {draft.source && <p>Catalog reference · <a href={draft.source.url} target="_blank" rel="noopener noreferrer">{draft.source.title}</a></p>}
        {draft.alternatives.map(a => <p key={a.species}>Alternative · {a.species} · {a.reason}</p>)}
        <label>Plant name or nickname<input required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
        <div className="onboarding-grid">{Object.entries(labels).map(([key, label]) => <label key={key}>{label}
          <input maxLength={300} value={values[key] || ""} placeholder="Unknown"
            onChange={e => setValues(current => ({ ...current, [key]: e.target.value }))} />
          <small>{values[key] !== draft.values[key] ? "Edited by you" : draft.provenance[key].replaceAll("_", " ")}</small>
          {values[key] === draft.values[key] && draft.fieldSources?.[key] && <a href={draft.fieldSources[key].url}
            target="_blank" rel="noopener noreferrer">{draft.fieldSources[key].title}</a>}
        </label>)}</div>
        <label>Location (optional)<input maxLength={120} value={location} onChange={e => setLocation(e.target.value)} /></label>
        <label>Reminder interval in days<input type="number" min="1" max="365" required value={days}
          onChange={e => setDays(Number(e.target.value))} /></label>
        <p>The initial 7-day reminder is a scheduling default. Check soil moisture before watering.</p>
        <div className="modal-actions"><button type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Retry identification</button>
          <button type="submit" disabled={busy}>Confirm and save plant</button></div>
      </form>}
      <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
    </section>
  </div>;
}
