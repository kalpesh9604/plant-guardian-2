import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";

export default function BotanicalProfile({ plantId }) {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`/onboarding/plants/${plantId}/profile`, { signal: controller.signal })
      .then(result => setProfile(result.profile)).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [plantId]);
  if (error) return <p role="alert">{error}</p>;
  if (!profile) return null;
  return <section className="intelligence-section"><h3>Botanical profile</h3>
    {profile.confidence != null && <p>AI identification estimate · {Math.round(profile.confidence * 100)}% · uncalibrated</p>}
    {profile.evidence && <p>Identification evidence · {profile.evidence}</p>}
    <div className="intelligence-grid">{Object.entries(profile.values).map(([key, value]) => <article key={key}>
      <h4>{key.replace(/([A-Z])/g, " $1")}</h4><p>{value || "Unknown"}</p>
      <small>{profile.provenance[key].replaceAll("_", " ")}</small>
      {profile.fieldSources?.[key] && <a href={profile.fieldSources[key].url} target="_blank" rel="noopener noreferrer">{profile.fieldSources[key].title}</a>}
    </article>)}</div>
    {profile.source && <a href={profile.source.url} target="_blank" rel="noopener noreferrer">{profile.source.title}</a>}
    {profile.alternatives.map(a => <p key={a.species}>Alternative · {a.species} · {a.reason}</p>)}
  </section>;
}
