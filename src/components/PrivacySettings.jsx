import { useEffect, useState } from "react";
import { Download, LoaderCircle, ShieldCheck, Trash2 } from "lucide-react";
import { apiBlob, apiRequest } from "../services/api";
import "./PrivacySettings.css";

function PrivacySettings({ user, onAccountDeleted }) {
  const [consentData, setConsentData] = useState(null);
  const [qualityData, setQualityData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    Promise.all([
      apiRequest("/privacy/consents", { signal: controller.signal }),
      apiRequest("/data-quality", { signal: controller.signal })
    ]).then(([consents, quality]) => {
      if (!active) return;
      setConsentData(consents);
      setQualityData(quality);
    }).catch(loadError => {
      if (active && loadError.name !== "AbortError") setError(loadError.message);
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  async function updateConsent(purpose, enabled) {
    setBusy(purpose);
    setError("");
    setNotice("");
    try {
      const updated = await apiRequest(`/privacy/consents/${purpose}`, {
        method: "PUT",
        body: JSON.stringify({ enabled })
      });
      setConsentData(updated);
      setNotice(enabled
        ? "Consent saved. Future requests for this purpose may be sent to Google Gemini."
        : "Consent revoked. Future requests for this purpose will be blocked.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  async function exportData() {
    setBusy("export");
    setError("");
    setNotice("");
    try {
      const blob = await apiBlob("/privacy/export");
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "plant-guardian-data-export.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Your account export has been prepared.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy("");
    }
  }

  async function deleteAccount(event) {
    event.preventDefault();
    setBusy("delete");
    setError("");
    setNotice("");
    try {
      await apiRequest("/privacy/account", {
        method: "DELETE",
        body: JSON.stringify({
          currentPassword: password,
          confirmation
        })
      });
      onAccountDeleted();
    } catch (requestError) {
      setError(requestError.message);
      setBusy("");
    }
  }

  return (
    <div className="privacy-settings">
      <section className="privacy-card" aria-labelledby="privacy-title">
        <div className="privacy-heading">
          <div>
            <span className="privacy-kicker"><ShieldCheck size={14} /> PRIVACY CONTROLS</span>
            <h3 id="privacy-title">External AI data sharing</h3>
            <p>Each purpose is optional, separate, and disabled until you choose to enable it.</p>
          </div>
        </div>
        {loading ? (
          <p className="privacy-status"><LoaderCircle size={16} className="privacy-spin" /> Loading privacy settings…</p>
        ) : consentData ? (
          <>
            <div className="privacy-consent-list">
              {consentData.consents.map(consent => (
                <article className="privacy-consent" key={consent.purpose}>
                  <div>
                    <h4>{consent.label}</h4>
                    <p>Provider: Google Gemini. Information sent:</p>
                    <ul>{consent.dataCategories.map(category => <li key={category}>{category}</li>)}</ul>
                    <p>{consent.retention}</p>
                    <p className="privacy-note">{consent.revocationNote}</p>
                  </div>
                  <label className="privacy-toggle">
                    <input
                      type="checkbox"
                      checked={consent.enabled}
                      disabled={Boolean(busy)}
                      aria-label={`Allow ${consent.label} data to be sent to Google Gemini`}
                      onChange={event => updateConsent(consent.purpose, event.target.checked)}
                    />
                    <span>{consent.enabled ? "Enabled" : "Disabled"}</span>
                  </label>
                </article>
              ))}
            </div>
            <details className="privacy-history">
              <summary>Consent history ({consentData.history.length})</summary>
              {consentData.history.length ? (
                <ol>
                  {consentData.history.map(item => (
                    <li key={item.id}>
                      {item.purpose === "gemini_chat" ? "AI Assistant" : "Photo assessment"}{" "}
                      {item.enabled ? "enabled" : "disabled"} · {item.recorded_at} · disclosure {item.disclosure_version}
                    </li>
                  ))}
                </ol>
              ) : <p>No consent changes have been recorded.</p>}
            </details>
          </>
        ) : <p className="privacy-status">Privacy settings could not be loaded.</p>}
      </section>

      <section className="privacy-card" aria-labelledby="quality-title">
        <div className="privacy-heading">
          <div>
            <span className="privacy-kicker">RECORD REVIEW</span>
            <h3 id="quality-title">Data quality</h3>
            <p>These findings use only your saved records. They do not diagnose plants or edit data.</p>
          </div>
        </div>
        {qualityData ? (
          <>
            <p className="privacy-scope">{qualityData.plantsChecked} plants checked · {qualityData.findings.length} findings</p>
            {qualityData.findings.length ? (
              <ul className="quality-findings">
                {qualityData.findings.map((finding, index) => (
                  <li key={`${finding.code}-${finding.plantId}-${finding.recordId || index}`}>
                    <strong>{finding.title}</strong>
                    <span>{finding.plantName}</span>
                    <p>{finding.suggestion}</p>
                    <small className="quality-evidence">Evidence: {JSON.stringify(finding.evidence)}</small>
                  </li>
                ))}
              </ul>
            ) : <p className="privacy-status">No findings from the current checks.</p>}
          </>
        ) : !loading && <p className="privacy-status">Data-quality findings could not be loaded.</p>}
      </section>

      <section className="privacy-card" aria-labelledby="export-title">
        <div className="privacy-heading">
          <div>
            <span className="privacy-kicker">YOUR ACCOUNT DATA</span>
            <h3 id="export-title">Export or delete</h3>
            <p>Exports include your saved records and photo bytes. Deletion permanently removes account data.</p>
          </div>
          <button type="button" className="secondary-button" onClick={exportData} disabled={Boolean(busy)}>
            {busy === "export" ? <LoaderCircle size={16} className="privacy-spin" /> : <Download size={16} />}
            Export my data
          </button>
        </div>
        <form className="privacy-delete-form" onSubmit={deleteAccount}>
          <p>To delete the account, enter your current password and type your account email exactly: <strong>{user.email}</strong></p>
          <label>
            Account email confirmation
            <input
              type="email"
              autoComplete="email"
              value={confirmation}
              onChange={event => setConfirmation(event.target.value)}
              required
            />
          </label>
          <label>
            Current password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              required
            />
          </label>
          <button type="submit" className="privacy-delete-button" disabled={Boolean(busy) || confirmation !== user.email}>
            {busy === "delete" ? <LoaderCircle size={16} className="privacy-spin" /> : <Trash2 size={16} />}
            Permanently delete account
          </button>
        </form>
      </section>

      {error && <p className="privacy-message is-error" role="alert">{error}</p>}
      {notice && <p className="privacy-message" role="status">{notice}</p>}
    </div>
  );
}

export default PrivacySettings;
