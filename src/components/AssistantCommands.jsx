import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../services/api";
import { parsePlantCommand } from "../services/plantCommands";

export default function AssistantCommands({ plants, onAddPlant, onOpenPlant, onChanged, onCareRecorded }) {
  const [text, setText] = useState("");
  const [proposal, setProposal] = useState(null);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [placement, setPlacement] = useState(false);
  const [light, setLight] = useState("");
  const [suggestions, setSuggestions] = useState(null);
  const speech = useRef(null);
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  useEffect(() => () => speech.current?.abort(), []);
  function voice() {
    if (!SpeechRecognition) return;
    speech.current?.abort();
    const recognition = new SpeechRecognition();
    speech.current = recognition;
    recognition.lang = navigator.language || "en-US";
    recognition.onresult = e => { setText(e.results[0][0].transcript.slice(0, 250)); setProposal(null); setResult(""); };
    recognition.onerror = () => setError("Voice input was unavailable. Type your command instead.");
    try { recognition.start(); } catch { setError("Voice input could not start."); }
  }
  async function preview(event) {
    event.preventDefault(); setProposal(null); setResult(""); setError(""); setPlacement(false); setSuggestions(null);
    const action = parsePlantCommand(text, plants);
    if (action.type === "unsupported") { setError("Try one of the example commands below."); return; }
    if (action.type === "unresolved") { setError("No unique plant matches that name. Use its exact nickname."); return; }
    if (action.type === "placement") { setPlacement(true); return; }
    if (["summary", "attention", "explain"].includes(action.type)) {
      setBusy(true);
      try {
        if (action.type === "explain") {
          const state = await apiRequest(`/intelligence/plants/${action.plant.id}`);
          setResult(state.anomalies.length ? state.anomalies.map(a =>
            `${a.title} · ${a.reason} · ${a.evidence.map(e => e.summary).join("; ")}`).join("\n")
            : "No review flags in the saved evidence. A cause cannot be established from the records.");
        } else if (action.type === "summary") {
          const state = await apiRequest(`/intelligence/plants/${action.plant.id}`);
          setResult(`${state.plant.name} · ${state.history.records} recent records · ${state.anomalies.length} review flags. Latest record: ${state.latestRecord?.summary || "Unknown"}.`);
        } else {
          let after = null, flags = [];
          do {
            const page = await apiRequest(`/intelligence/collection${after == null ? "" : "?after=" + after}`);
            flags = [...flags, ...page.entries.filter(p => p.anomalies.length).map(p => p.plant.name)];
            after = page.nextAfter;
          } while (after != null);
          setResult(flags.length ? `Plants with review flags · ${flags.join(", ")}` : "No review flags in the available records.");
        }
      } catch (e) { setError(e.message); } finally { setBusy(false); }
      return;
    }
    setProposal(action);
  }
  async function findPlacement(event) {
    event.preventDefault(); setBusy(true); setError(""); setSuggestions(null);
    try {
      const data = await apiRequest("/intelligence/botanical-library");
      setSuggestions(data.profiles.filter(p => p.lightCategories.includes(light)));
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!proposal) return;
    if (proposal.type === "add") { setProposal(null); onAddPlant(); return; }
    if (proposal.type === "compare") { setProposal(null); onOpenPlant(proposal.plant.id, "visual"); return; }
    setBusy(true); setError("");
    try {
      if (proposal.type === "rename") {
        const r = await apiRequest(`/plants/${proposal.plant.id}`, { method: "PUT", body: JSON.stringify({ name: proposal.name }) });
        onChanged(r.plant); setResult("Plant nickname updated.");
      } else if (proposal.type === "water") {
        await apiRequest(`/care/${proposal.plant.id}`, { method: "POST", body: JSON.stringify({ action_type: "watering" }) });
        onCareRecorded(); setResult("Watering recorded for " + proposal.plant.name + ".");
      }
      setProposal(null); setText("");
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const description = proposal?.type === "rename" ? `Rename ${proposal.plant.name} to ${proposal.name}?` :
    proposal?.type === "water" ? `Record that you watered ${proposal.plant.name} now?` :
    proposal?.type === "compare" ? `Open photo comparison for ${proposal.plant.name}?` : "Open plant onboarding?";
  return <section className="panel intelligence-section" aria-label="Plant commands">
    <h2>Plant commands</h2>
    <p>Use an exact plant nickname. Commands prepare actions for your confirmation.</p>
    <form className="intelligence-form" onSubmit={preview}>
      <label>Plant command<input required maxLength={250} value={text} onChange={e => { setText(e.target.value); setProposal(null); setResult(""); }} /></label>
      <button disabled={busy}>Preview command</button>
    </form>
    {SpeechRecognition && <><p>Browser speech recognition may use an online service. Review the transcript before previewing.</p>
      <button type="button" disabled={busy} onClick={voice}>Use browser voice input</button></>}
    <details><summary>Example commands</summary><p>Record that I watered Fern today · Rename Fern to Office fern ·
      Summarize Fern · Compare Fern photos with last month · Explain why Fern leaves look different · Find plants suitable for my balcony · Show plants needing attention · Add this plant</p></details>
    {error && <p role="alert">{error}</p>}{result && <p role="status" style={{ whiteSpace: "pre-wrap" }}>{result}</p>}
    {placement && <form className="intelligence-form" onSubmit={findPlacement}>
      <p>Choose the light your balcony receives. Suggestions use broad catalog guidance and do not assess outdoor temperature or wind.</p>
      <label>Balcony light<select required value={light} onChange={e => { setLight(e.target.value); setSuggestions(null); }}>
        <option value="">Select light</option><option value="low">Low light</option><option value="indirect">Indirect light</option>
        <option value="bright_indirect">Bright indirect light</option><option value="direct">Direct sun</option>
      </select></label>
      <button disabled={busy}>Find matching profiles</button>
      {suggestions && (suggestions.length ? suggestions.map(p => <p key={p.species}>{p.species} · {p.light} ·
        <a href={p.url} target="_blank" rel="noopener noreferrer">{p.publisher}</a></p>) : <p>No catalog matches for this light category.</p>)}
    </form>}
    {proposal && <div className="intelligence-flag"><p>{description}</p>
      <button type="button" disabled={busy} onClick={confirm}>Confirm command</button>
      <button type="button" disabled={busy} onClick={() => setProposal(null)}>Cancel command</button></div>}
  </section>;
}
