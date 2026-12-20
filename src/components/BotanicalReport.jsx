import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../services/api";

export default function BotanicalReport({ plantId }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const section = useRef(null);
  useEffect(() => {
    const clear = () => section.current?.classList.remove("print-passport");
    window.addEventListener("afterprint", clear);
    return () => window.removeEventListener("afterprint", clear);
  }, []);
  function printPassport() {
    section.current?.classList.add("print-passport");
    try { window.print(); } catch (error) { section.current?.classList.remove("print-passport"); throw error; }
  }
  function printReport() {
    section.current?.classList.remove("print-passport");
    window.print();
  }
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`/intelligence/plants/${plantId}/report`, { signal: controller.signal }).then(setReport)
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [plantId]);
  if (error) return <p role="alert">{error}</p>;
  if (!report) return <p role="status">Preparing report…</p>;
  return <section ref={section} className="intelligence-section"><button type="button" onClick={printReport}>Print or save as PDF</button>
    <button type="button" onClick={printPassport}>Print plant passport</button>
    <div className="plant-passport"><h2>Plant passport · {report.state.plant.name}</h2>
      <p>Species · {report.state.plant.species || "Unknown"}</p>
      <p>Prepared {report.generatedAt} · Plant record {report.state.plant.id}</p>
      {report.profile && <p>Reference · <a href={report.profile.url}>{report.profile.publisher}</a></p>}
      <p>Private owner record. Review before sharing. This is a garden record, not a certification.</p>
    </div>
    <div className="intelligence-report"><h2>{report.state.plant.name} · botanical report</h2><p>Generated {report.generatedAt}</p>
      <h3>Recorded condition</h3>{Object.entries(report.state.current).map(([key, field]) => <p key={key}>
        <strong>{key.replaceAll("_", " ")}</strong> · {typeof field.value === "object" ? `${field.value.value} ${field.value.unit}` : field.value} · {field.basis} · {field.evidence.at}
      </p>)}
      <h3>Recent changes</h3>{report.state.changes.map(c => <p key={c.key}>{c.key} · {JSON.stringify(c.previous?.value ?? null)} → {JSON.stringify(c.current.value)}</p>)}
      <h3>Review flags</h3>{report.state.anomalies.map((a, i) => <p key={i}>{a.title} · {a.reason}</p>)}
      <h3>Care evidence and reported outcomes</h3>{report.care.linked.map((l, i) => <p key={i}>{l.action} · {l.treatment.summary} · {l.outcome}</p>)}
      <p>{report.care.resilience.symptomReportDates} symptom-report dates · {report.care.resilience.reportedImproved} reported improvements.</p>
      <p>Reported improvement score · {report.care.resilience.improvementScore === null ? "Insufficient clear outcomes" : report.care.resilience.improvementScore + "/100"}. {report.care.resilience.scoreExplanation}</p>
      <h3>Visual comparisons</h3>{report.visualReports.map((v, i) => <p key={i}>{v.beforeAt} → {v.afterAt} · {v.notes}</p>)}
      <h3>Hypothetical scenarios</h3>{report.scenarios.map((s, i) => <p key={i}>{s.name} · {s.assumptions}</p>)}
      <h3>References</h3>{report.profile && <p><a href={report.profile.url}>{report.profile.species} · {report.profile.publisher}</a></p>}
      {report.graph.edges.filter(e => e.citation).map((e, i) => <p key={i}><a href={e.citation.url}>{e.citation.title}</a> · user-entered</p>)}
      <p>{report.limitations} {report.care.limitations}</p>
    </div>
  </section>;
}
