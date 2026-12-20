import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";

export default function AdaptiveCareReview({ plantId, resilience = false }) {
  const [data, setData] = useState(null);
  const [assessment, setAssessment] = useState("");
  const [action, setAction] = useState("");
  const [treatment, setTreatment] = useState("");
  const [outcome, setOutcome] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`/intelligence/plants/${plantId}/care-evidence`, { signal: controller.signal }).then(setData)
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [plantId, revision]);
  async function save(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await apiRequest(`/intelligence/plants/${plantId}/care-evidence`, { method: "POST", body: JSON.stringify({
        assessmentId: Number(assessment), actionIndex: Number(action), treatmentId: Number(treatment), outcomeId: Number(outcome)
      }) });
      setAssessment(""); setAction(""); setTreatment(""); setOutcome(""); setRevision(v => v + 1);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  if (!data) return <p role={error ? "alert" : "status"}>{error || "Loading care evidence…"}</p>;
  if (resilience) return <section className="intelligence-section"><h3>Resilience analysis</h3>
    <p>Reported improvement score · {data.resilience.improvementScore === null ? "Insufficient clear outcomes" : data.resilience.improvementScore + "/100"} · {data.resilience.scoredOutcomes} clear outcomes</p>
    <p>{data.resilience.scoreExplanation} This is a history summary, not a validated biological resilience score.</p>
    <p>{data.resilience.symptomReportDates} dates with symptom reports · {data.resilience.reportedImproved} improved outcomes out of {data.resilience.reportedOutcomes} reported outcomes.</p>
    <p>{data.resilience.interpretation}</p>
    {data.resilience.recurringSymptoms.map(s => <p key={s.symptom}>{s.symptom} · reported on {s.dates} dates</p>)}
    {data.resilience.reportedImprovementIntervals.map(i => <p key={i.outcome.id}>{i.days} days between recorded treatment and reported improvement · {i.outcome.at}</p>)}
    <p>Review recurring reports and growing conditions before changing care. Timing does not establish treatment effectiveness.</p>
    {data.resilience.evidence.map(e => <p key={e.id}>{e.at} · {e.summary}</p>)}
    <p>{data.limitations}</p>{data.truncated && <p>Older history is outside this review.</p>}
  </section>;
  const selected = data.assessments.find(a => String(a.id) === assessment);
  return <section className="intelligence-section"><h3>Adaptive care review</h3>
    <p>Link a recommended action to a performed intervention and its reported outcome. Review suggestions use these explicit links.</p>
    {error && <p role="alert">{error}</p>}
    {data.suggestions.map((s, i) => <article key={i} className="intelligence-flag"><strong>{s.action}</strong>
      <p>{s.improved} improved reports among {s.outcomes.length} linked outcomes.</p><p>{s.suggestion}</p>
    </article>)}
    {!data.suggestions.length && <p>At least two linked outcomes for the same action are needed for a pattern.</p>}
    <form className="intelligence-form" onSubmit={save}>
      <label>Assessment<select required value={assessment} onChange={e => { setAssessment(e.target.value); setAction(""); }}>
        <option value="">Select assessment</option>{data.assessments.map(a => <option key={a.id} value={a.id}>{a.at} · {a.summary}</option>)}
      </select></label>
      <label>Recommended action<select required value={action} onChange={e => setAction(e.target.value)}>
        <option value="">Select action</option>{selected?.actions.map((a, i) => <option key={i} value={i}>{a}</option>)}
      </select></label>
      <label>Performed treatment<select required value={treatment} onChange={e => { setTreatment(e.target.value); setOutcome(""); }}>
        <option value="">Select treatment</option>{data.treatments.map(t => <option key={t.id} value={t.id}>{t.at} · {t.summary}</option>)}
      </select></label>
      <label>Reported outcome<select required value={outcome} onChange={e => setOutcome(e.target.value)}>
        <option value="">Select outcome</option>{data.outcomes.filter(o => String(o.relatedId) === treatment).map(o => <option key={o.id} value={o.id}>{o.at} · {o.summary}</option>)}
      </select></label>
      <button disabled={busy}>Save evidence link</button>
    </form><p>{data.limitations}</p>
  </section>;
}
