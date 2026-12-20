import { useEffect, useState } from "react";
import AssessmentFollowUp from "./AssessmentFollowUp";
import {
  Archive,
  ArrowDown,
  Camera,
  Check,
  Clock3,
  Leaf,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sprout,
  Trash2,
  Upload
} from "lucide-react";
import { apiBlob, apiRequest } from "../services/api";
import { formatDateTime } from "../services/formatDate";
import "./PlantMemory.css";

const tabs = [
  { id: "overview", label: "Overview" },
  { id: "timeline", label: "Memory timeline" },
  { id: "health", label: "Health" },
  { id: "diagnoses", label: "Diagnoses" },
  { id: "treatments", label: "Treatments" },
  { id: "growth", label: "Growth journal" },
  { id: "observations", label: "Observations" },
  { id: "evidence", label: "Evidence notes" },
  { id: "root-zone", label: "Root-zone journal" },
  { id: "soil", label: "Soil journal" },
  { id: "propagation", label: "Propagation" },
  { id: "care", label: "Care history" },
  { id: "photos", label: "Photos" }
];

const categoryByTab = {
  overview: "all",
  timeline: "all",
  health: "health",
  diagnoses: "diagnoses",
  treatments: "treatments",
  growth: "growth",
  observations: "observations",
  evidence: "evidence",
  "root-zone": "root_zone",
  soil: "soil",
  propagation: "growth",
  care: "care"
};

const eventLabels = {
  health_assessment: "Health assessment",
  diagnosis: "AI image assessment",
  care_recommendation: "Rule-based care recommendation",
  treatment_recommendation: "Treatment recommendation",
  treatment_performed: "Treatment performed",
  treatment_outcome: "Treatment outcome",
  growth_milestone: "Growth milestone",
  propagation: "Propagation record",
  environmental_observation: "Environmental observation",
  soil_sample: "Soil sample",
  evidence_note: "Source-linked research note",
  observation: "Plant observation",
  care: "Care activity",
  photo: "Plant photo"
};

const sourceLabels = {
  user_reported: "User reported",
  ai_generated: "AI-generated assessment",
  rule_based: "Rule-based assessment",
  verified_external: "Verified external information",
  prediction: "Prediction"
};

const measurementTypeLabels = {
  air_temperature: "Air temperature",
  relative_humidity: "Relative humidity",
  light_intensity: "Light intensity",
  soil_moisture: "Soil moisture",
  soil_ph: "Soil pH",
  water_ph: "Water pH",
  water_conductivity: "Water electrical conductivity",
  other: "Other"
};

function PlantPhoto({ plantId, photo, dateFormat }) {
  const [imageUrl, setImageUrl] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let objectUrl = "";

    apiBlob(`/memory/plants/${plantId}/photos/${photo.id}/content`)
      .then(blob => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setImageUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(loadError => {
        if (active) setError(loadError.message);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [plantId, photo.id]);

  return (
    <figure className="memory-photo">
      {imageUrl ? (
        <img src={imageUrl} alt={`Saved photo of ${photo.plant_name || "this plant"}`} />
      ) : (
        <div className="memory-photo-placeholder">
          {error ? <span role="alert">{error}</span> : <LoaderCircle size={22} className="memory-spin" />}
        </div>
      )}
      <figcaption>
        <strong>{photo.photo_source === "ai_analysis" ? "Photo used for AI assessment" : "Plant photo"}</strong>
        <small>{formatDateTime(photo.created_at, dateFormat)}</small>
        <small>{Math.round(photo.size_bytes / 1024)} KB · {photo.mime_type}</small>
      </figcaption>
    </figure>
  );
}

function EventCard({ event, dateFormat, plantId, onSaved }) {
  const [lineage, setLineage] = useState(null);
  const [lineageLoading, setLineageLoading] = useState(false);
  const [lineageError, setLineageError] = useState("");
  const [showLineage, setShowLineage] = useState(false);
  const [replay, setReplay] = useState(null);
  const [replayLoading, setReplayLoading] = useState(false);
  const details = event.event_data || {};
  const evidence = details.evidence;
  const measurementType = typeof details.measurement?.type === "string"
    ? details.measurement.type
    : "";
  const extras = [
    details.details,
    details.observation,
    details.notes,
    details.rootZone?.visibility
      ? `Root visibility (user reported): ${details.rootZone.visibility.replaceAll("_", " ")}`
      : "",
    details.rootZone?.rootNotes ? `Root observations: ${details.rootZone.rootNotes}` : "",
    details.rootZone?.drainageNotes ? `Drainage observations: ${details.rootZone.drainageNotes}` : "",
    details.rootZone?.containerDimensions
      ? `Container dimensions (user reported): ${details.rootZone.containerDimensions.width} x ${details.rootZone.containerDimensions.height} ${details.rootZone.containerDimensions.unit}`
      : "",
    details.rootZone?.imageQuality
      ? `Image quality (user described): ${details.rootZone.imageQuality.replaceAll("_", " ")}`
      : "",
    event.photo_id && details.observationContext === "root_zone"
      ? "Private photo attached; view it here or in the Photos section."
      : "",
    details.recommendation,
    details.analysis?.possibleIssue,
    details.analysis?.visualEvidence,
    details.method ? `Method: ${details.method.replaceAll("_", " ")}` : "",
    details.parentName ? `Parent plant: ${details.parentName}` : "",
    details.status ? `Recorded outcome: ${details.status.replaceAll("_", " ")}` : "",
    details.outcomeAt ? `Outcome date: ${details.outcomeAt}` : "",
    details.medium ? `Growing medium: ${details.medium}` : "",
    details.texture ? `Texture: ${details.texture}` : "",
    details.drainage ? `Drainage: ${details.drainage}` : "",
    details.phValue !== null && details.phValue !== undefined
      ? `Soil pH: ${details.phValue} · ${details.phBasis}${details.phMethod ? ` · Method: ${details.phMethod}` : ""}`
      : "",
    details.reportedStage ? `Reported stage: ${details.reportedStage.replace("_", " ")}` : "",
    details.observationContext
      ? `Observation context: ${details.observationContext.replaceAll("_", " ")}`
      : "",
    evidence
      ? `Subject: ${evidence.subjectType.replaceAll("_", " ")} · ${evidence.subjectName}`
      : "",
    evidence
      ? `Relationship: ${evidence.relationship.replaceAll("_", " ")} · Record type: ${evidence.evidenceKind.replaceAll("_", " ")}`
      : "",
    details.measurement
      ? `${measurementType ? `${measurementTypeLabels[measurementType] || measurementType.replaceAll("_", " ")}: ` : ""}${details.measurement.value} ${details.measurement.unit}${details.measurement.kind ? ` · ${details.measurement.kind}` : ""}${details.measurement.method ? ` · Method: ${details.measurement.method}` : ""}`
      : ""
  ].filter(Boolean);

  async function toggleLineage() {
    if (showLineage) {
      setShowLineage(false);
      return;
    }
    if (lineage) {
      setShowLineage(true);
      return;
    }

    setLineageLoading(true);
    setLineageError("");
    try {
      const result = await apiRequest(`/lineage/${details.lineageRunId}`);
      setLineage(result.lineage);
      setShowLineage(true);
    } catch (error) {
      setLineageError(error.message);
    } finally {
      setLineageLoading(false);
    }
  }

  async function replayLineage() {
    setReplayLoading(true);
    setLineageError("");
    try {
      const result = await apiRequest(`/lineage/${details.lineageRunId}/replay`, {
        method: "POST"
      });
      setReplay(result);
    } catch (error) {
      setLineageError(error.message);
    } finally {
      setReplayLoading(false);
    }
  }

  return (
    <article className="memory-event">
      <span className="memory-event-icon">
        {event.record_type === "photo" ? <Camera size={17} /> : <Leaf size={17} />}
      </span>
      <div className="memory-event-content">
        <div className="memory-event-heading">
          <strong>
            {details.observationContext === "root_zone"
              ? "Root-zone observation"
              : details.observationContext === "evidence_note"
                ? "Source-linked research note"
                : eventLabels[event.record_type] || event.record_type}
          </strong>
          <time><Clock3 size={13} /> {formatDateTime(event.occurred_at, dateFormat)}</time>
        </div>
        <p>{event.summary}</p>
        {details.followUp && <section className="memory-lineage-details" aria-label="Follow-up comparison">
          <p><strong>Baseline assessment</strong> · {details.followUp.baselineSummary}</p>
          <p>Baseline date · {formatDateTime(details.followUp.baselineOccurredAt, dateFormat)}</p>
          <p>Reported changes · {details.followUp.changes}</p>
          <p>Reported outcome · {details.followUp.outcome}</p>
          {details.followUp.treatment && <p>Related treatment · {details.followUp.treatment.summary}</p>}
          <p>Changes and outcomes are reported observations. Treatment causation is unconfirmed.</p>
          {details.analysis?.visualComparison && <p>AI visual comparison · {details.analysis.visualComparison}</p>}
        </section>}
        {details.analysis && (
          <div className="memory-assessment-summary">
            <span>Condition: {details.analysis.condition || "Unclear"}</span>
            <span>Severity: {details.analysis.severity || "Unknown"}</span>
            <span>Limitations: {details.analysis.limitations}</span>
          </div>
        )}
        {extras.length > 0 && (
          <ul className="memory-event-details">
            {extras.map((detail, index) => <li key={`${event.id}-${index}`}>{detail}</li>)}
          </ul>
        )}
        {evidence && (
          <section className="memory-lineage-details" aria-label="User-entered source citation">
            <p><strong>Personal citation · not independently verified</strong></p>
            <p>{evidence.source.title} · {evidence.source.publisher}</p>
            <a href={evidence.source.url} target="_blank" rel="noopener noreferrer">
              Open user-entered source
            </a>
            {evidence.source.publishedAt && <p>Publication date (entered): {evidence.source.publishedAt}</p>}
            {evidence.source.checkedAt && <p>Source check date (entered): {evidence.source.checkedAt}</p>}
            {evidence.source.version && <p>Version (entered): {evidence.source.version}</p>}
            {evidence.source.region && <p>Region (entered): {evidence.source.region}</p>}
            {evidence.source.license && <p>License (entered; not verified): {evidence.source.license}</p>}
            {evidence.limitations && <p>Limitations (entered): {evidence.limitations}</p>}
          </section>
        )}
        {details.outcome && (
          <span className="memory-outcome">Reported outcome: {details.outcome.replace("_", " ")}</span>
        )}
        {details.lineageRunId && (
          <div className="memory-lineage">
            <button
              type="button"
              className="memory-lineage-trigger"
              onClick={toggleLineage}
              disabled={lineageLoading}
              aria-expanded={showLineage}
              aria-controls={`lineage-${event.source_kind}-${event.id}`}
            >
              {lineageLoading ? "Loading analysis provenance…" : showLineage ? "Hide analysis provenance" : "View analysis provenance"}
            </button>
            {lineageError && <p className="memory-error" role="alert">{lineageError}</p>}
            {showLineage && lineage && (
              <section
                id={`lineage-${event.source_kind}-${event.id}`}
                className="memory-lineage-details"
                aria-label="Analysis provenance"
              >
                <dl>
                  <div><dt>Run ID</dt><dd>{lineage.run_id}</dd></div>
                  <div><dt>Source</dt><dd>{lineage.source_type}</dd></div>
                  {lineage.provider && <div><dt>Provider</dt><dd>{lineage.provider}</dd></div>}
                  {lineage.model && <div><dt>Model</dt><dd>{lineage.model}</dd></div>}
                  {lineage.ruleset_version && <div><dt>Ruleset</dt><dd>{lineage.ruleset_version}</dd></div>}
                  {lineage.prompt_version && <div><dt>Prompt version</dt><dd>{lineage.prompt_version}</dd></div>}
                  <div><dt>Replayability</dt><dd>{lineage.replayability === "deterministic" ? "Deterministic with the same saved inputs and ruleset" : "Traceable only; exact replay is not guaranteed"}</dd></div>
                </dl>
                <p>Input references: {JSON.stringify(lineage.input_references)}</p>
                <p>Output references: {JSON.stringify(lineage.output_references)}</p>
                <ul>{lineage.limitations.map((limitation, index) => <li key={`${lineage.run_id}-${index}`}>{limitation}</li>)}</ul>
                {lineage.replayability === "deterministic" && (
                  <div className="memory-lineage-replay">
                    <button type="button" className="memory-secondary-button" onClick={replayLineage} disabled={replayLoading}>
                      {replayLoading ? "Replaying…" : "Replay from saved inputs"}
                    </button>
                    {replay && (
                      <p role="status">
                        {replay.reproduced
                          ? "Saved rule-based output reproduced exactly."
                          : "Replay differs from the saved output; inspect the saved records and ruleset version."}
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
        <div className="memory-event-meta">
          <span>{sourceLabels[event.source_type] || event.source_type}</span>
          {event.confidence == null
            ? <span>No confidence score provided</span>
            : <span>Recorded confidence: {Math.round(event.confidence * 100)}%</span>}
        </div>
        {plantId && event.source_kind === "memory" && event.record_type === "diagnosis" && event.source_type === "ai_generated" && (
          <AssessmentFollowUp plantId={plantId} assessmentId={event.id} onSaved={onSaved} />
        )}
      </div>
    </article>
  );
}

function getLocalDateTimeValue() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

function PlantMemory({ plantId, plant, onPlantUpdated, dateFormat }) {
  const [tab, setTab] = useState("overview");
  const [revision, setRevision] = useState(0);
  const [pageData, setPageData] = useState({
    key: "",
    profile: null,
    events: [],
    photos: [],
    plants: [],
    soilSamples: [],
    propagationRecords: [],
    cursor: null,
    hasMore: false,
    error: ""
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  const [summary, setSummary] = useState("");
  const [details, setDetails] = useState("");
  const [recordType, setRecordType] = useState("observation");
  const [treatmentRecordType, setTreatmentRecordType] = useState("treatment_performed");
  const [measurementValue, setMeasurementValue] = useState("");
  const [measurementUnit, setMeasurementUnit] = useState("");
  const [measurementType, setMeasurementType] = useState("other");
  const [measurementKind, setMeasurementKind] = useState("estimated");
  const [measurementMethod, setMeasurementMethod] = useState("");
  const [soilSampleAt, setSoilSampleAt] = useState(getLocalDateTimeValue);
  const [soilMedium, setSoilMedium] = useState("");
  const [soilTexture, setSoilTexture] = useState("");
  const [soilDrainage, setSoilDrainage] = useState("");
  const [soilPh, setSoilPh] = useState("");
  const [soilPhBasis, setSoilPhBasis] = useState("estimated");
  const [soilPhMethod, setSoilPhMethod] = useState("");
  const [soilNotes, setSoilNotes] = useState("");
  const [evidenceSearchInput, setEvidenceSearchInput] = useState("");
  const [evidenceSearch, setEvidenceSearch] = useState("");
  const [evidenceForm, setEvidenceForm] = useState({
    subject_type: "species",
    subject_name: "",
    relationship: "describes",
    evidence_kind: "reference",
    source_title: "",
    source_publisher: "",
    source_url: "",
    source_version: "",
    source_license: "",
    source_region: "",
    source_published_at: "",
    source_checked_at: "",
    limitations: ""
  });
  const [rootZoneSummary, setRootZoneSummary] = useState("");
  const [rootZoneVisibility, setRootZoneVisibility] = useState("unknown");
  const [rootZoneNotes, setRootZoneNotes] = useState("");
  const [rootZoneDrainage, setRootZoneDrainage] = useState("");
  const [rootZoneWidth, setRootZoneWidth] = useState("");
  const [rootZoneHeight, setRootZoneHeight] = useState("");
  const [rootZoneUnit, setRootZoneUnit] = useState("cm");
  const [rootZoneObservedAt, setRootZoneObservedAt] = useState(getLocalDateTimeValue);
  const [rootZoneImageQuality, setRootZoneImageQuality] = useState("");
  const [rootZoneImageSelected, setRootZoneImageSelected] = useState(false);
  const [reportedStage, setReportedStage] = useState("");
  const [observationContext, setObservationContext] = useState("general");
  const [observedAt, setObservedAt] = useState("");
  const [propagationMethod, setPropagationMethod] = useState("cutting");
  const [propagationStatus, setPropagationStatus] = useState("in_progress");
  const [propagationParentId, setPropagationParentId] = useState("");
  const [propagationStartedAt, setPropagationStartedAt] = useState(getLocalDateTimeValue);
  const [propagationNotes, setPropagationNotes] = useState("");
  const [relatedEventId, setRelatedEventId] = useState("");
  const [outcome, setOutcome] = useState("improved");
  const [careAction, setCareAction] = useState("watering");
  const [photoError, setPhotoError] = useState("");
  const [photoSaving, setPhotoSaving] = useState(false);
  const queryCategory = categoryByTab[tab];
  const querySearch = tab === "evidence" ? evidenceSearch : "";
  const key = `${plantId}:${tab}:${revision}:${querySearch}`;
  const data = pageData.key === key ? pageData : null;
  const events = data?.events || [];
  const photos = data?.photos || [];
  const propagationRecords = data?.propagationRecords || [];
  const soilSamples = data?.soilSamples || [];
  const plants = data?.plants || [];
  const treatmentEvents = events.filter(event => event.record_type === "treatment_performed");
  const loading = data === null;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      try {
        const [profileResult, historyResult, propagationResult, plantsResult, soilResult, rootZonePhotosResult] = await Promise.all([
          apiRequest(`/memory/plants/${plantId}/profile`, { signal: controller.signal }),
          tab === "photos"
            ? apiRequest(`/memory/plants/${plantId}/photos`, { signal: controller.signal })
            : ["propagation", "soil"].includes(tab)
              ? Promise.resolve({ events: [], nextCursor: null, hasMore: false })
            : apiRequest(
              `/memory/plants/${plantId}/events?category=${queryCategory}${querySearch ? `&search=${encodeURIComponent(querySearch)}` : ""}`,
              { signal: controller.signal }
            ),
          tab === "propagation"
            ? apiRequest(`/propagation/plants/${plantId}`, { signal: controller.signal })
            : Promise.resolve({ records: [], nextCursor: null, hasMore: false }),
          tab === "propagation"
            ? apiRequest("/plants", { signal: controller.signal })
            : Promise.resolve({ plants: [] }),
          tab === "soil"
            ? apiRequest(`/soil/plants/${plantId}`, { signal: controller.signal })
            : Promise.resolve({ records: [], nextCursor: null, hasMore: false }),
          tab === "root-zone"
            ? apiRequest(`/memory/plants/${plantId}/photos`, { signal: controller.signal })
            : Promise.resolve({ photos: [] })
        ]);
        if (!active) return;
        setPageData({
          key,
          profile: profileResult,
          events: tab === "photos" ? [] : historyResult.events,
          photos: tab === "photos"
            ? historyResult.photos
            : tab === "root-zone" ? rootZonePhotosResult.photos : [],
          plants: plantsResult.plants,
          propagationRecords: propagationResult.records,
          soilSamples: soilResult.records,
          cursor: tab === "propagation"
            ? propagationResult.nextCursor
            : tab === "soil"
              ? soilResult.nextCursor
              : tab === "photos" ? null : historyResult.nextCursor,
          hasMore: tab === "propagation"
            ? propagationResult.hasMore
            : tab === "soil"
              ? soilResult.hasMore
              : tab === "photos" ? false : historyResult.hasMore,
          error: ""
        });
      } catch (error) {
        if (active && error.name !== "AbortError") {
          setPageData({
            key,
            profile: null,
            events: [],
            photos: [],
            plants: [],
            propagationRecords: [],
            soilSamples: [],
            cursor: null,
            hasMore: false,
            error: error.message
          });
        }
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [plantId, tab, queryCategory, querySearch, key]);

  async function loadMore() {
    if (!data?.cursor || loadingMore) return;
    setLoadingMore(true);
    setActionError("");
    try {
      if (tab === "propagation") {
        const result = await apiRequest(
          `/propagation/plants/${plantId}?cursor=${encodeURIComponent(data.cursor)}`
        );
        setPageData(current => current.key === key ? {
          ...current,
          propagationRecords: [...current.propagationRecords, ...result.records],
          cursor: result.nextCursor,
          hasMore: result.hasMore
        } : current);
      } else if (tab === "soil") {
        const result = await apiRequest(
          `/soil/plants/${plantId}?cursor=${encodeURIComponent(data.cursor)}`
        );
        setPageData(current => current.key === key ? {
          ...current,
          soilSamples: [...current.soilSamples, ...result.records],
          cursor: result.nextCursor,
          hasMore: result.hasMore
        } : current);
      } else {
        const result = await apiRequest(
          `/memory/plants/${plantId}/events?category=${queryCategory}${querySearch ? `&search=${encodeURIComponent(querySearch)}` : ""}&cursor=${encodeURIComponent(data.cursor)}`
        );
        setPageData(current => current.key === key ? {
          ...current,
          events: [...current.events, ...result.events],
          cursor: result.nextCursor,
          hasMore: result.hasMore
        } : current);
      }
    } catch (error) {
      setActionError(error.message);
    } finally {
      setLoadingMore(false);
    }
  }

  async function saveMemoryEvent(event) {
    event.preventDefault();
    setSaving(true);
    setActionError("");
    try {
      const submittedRecordType = tab === "growth"
        ? "growth_milestone"
        : ["timeline", "evidence"].includes(tab)
          ? "observation"
          : tab === "treatments"
            ? treatmentRecordType
            : recordType;
      const payload = {
        record_type: submittedRecordType,
        summary: summary.trim(),
        details: details.trim() || undefined
      };
      if (observedAt) {
        const timestamp = new Date(observedAt);
        if (!Number.isFinite(timestamp.getTime())) {
          throw new Error("Enter a valid observation date and time.");
        }
        payload.occurred_at = timestamp.toISOString();
      }
      if (submittedRecordType === "growth_milestone" && reportedStage) {
        payload.reported_stage = reportedStage;
      }
      if (["observation", "environmental_observation"].includes(submittedRecordType)) {
        payload.observation_context = tab === "evidence"
          ? "evidence_note"
          : observationContext;
      }
      if (tab === "evidence") {
        payload.evidence = evidenceForm;
      }
      const hasMeasurement = measurementValue !== "" || measurementUnit.trim() !== "";
      if (
        ["growth_milestone", "environmental_observation"].includes(submittedRecordType) &&
        hasMeasurement &&
        (!measurementValue || !measurementUnit.trim() || !Number.isFinite(Number(measurementValue)))
      ) {
        throw new Error("Provide both a valid measurement value and unit, or leave both blank.");
      }
      if (submittedRecordType === "growth_milestone" && hasMeasurement) {
        if (Number(measurementValue) < 0) {
          throw new Error("Growth measurements cannot be negative.");
        }
        payload.measurement = {
          value: Number(measurementValue),
          unit: measurementUnit.trim()
        };
      }
      if (submittedRecordType === "environmental_observation" && hasMeasurement) {
        payload.measurement = {
          value: Number(measurementValue),
          unit: measurementUnit.trim(),
          kind: measurementKind,
          type: measurementType,
          method: measurementMethod.trim() || undefined
        };
      }
      if (submittedRecordType === "treatment_outcome") {
        payload.outcome = outcome;
        payload.related_event_id = Number(relatedEventId);
      }
      await apiRequest(`/memory/plants/${plantId}/events`, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setSummary("");
      setDetails("");
      setMeasurementValue("");
      setMeasurementUnit("");
      setMeasurementType("other");
      setMeasurementKind("estimated");
      setMeasurementMethod("");
      setObservedAt("");
      if (tab === "evidence") {
        setEvidenceForm({
          subject_type: "species",
          subject_name: "",
          relationship: "describes",
          evidence_kind: "reference",
          source_title: "",
          source_publisher: "",
          source_url: "",
          source_version: "",
          source_license: "",
          source_region: "",
          source_published_at: "",
          source_checked_at: "",
          limitations: ""
        });
      }
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function saveRootZoneObservation(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.image.files[0];
    setSaving(true);
    setActionError("");
    try {
      if (!rootZoneSummary.trim()) {
        throw new Error("Describe what you observed.");
      }
      const occurredAt = new Date(rootZoneObservedAt);
      if (!Number.isFinite(occurredAt.getTime())) {
        throw new Error("Enter a valid observation date and time.");
      }
      if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        throw new Error("Choose a JPG, PNG, or WEBP image.");
      }
      if (file && file.size > 5 * 1024 * 1024) {
        throw new Error("Image must be no larger than 5 MB.");
      }

      const hasWidth = rootZoneWidth.trim() !== "";
      const hasHeight = rootZoneHeight.trim() !== "";
      if (hasWidth !== hasHeight) {
        throw new Error("Enter both container dimensions or leave both blank.");
      }
      if (hasWidth) {
        const width = Number(rootZoneWidth);
        const height = Number(rootZoneHeight);
        if (
          !Number.isFinite(width) || width <= 0 || width > 500 ||
          !Number.isFinite(height) || height <= 0 || height > 500
        ) {
          throw new Error("Container dimensions must be greater than 0 and no more than 500.");
        }
      }

      const formData = new FormData();
      formData.append("summary", rootZoneSummary.trim());
      formData.append("occurred_at", occurredAt.toISOString());
      formData.append("root_visibility", rootZoneVisibility);
      if (rootZoneNotes.trim()) formData.append("root_notes", rootZoneNotes.trim());
      if (rootZoneDrainage.trim()) formData.append("drainage_notes", rootZoneDrainage.trim());
      if (hasWidth) {
        formData.append("container_width", String(Number(rootZoneWidth)));
        formData.append("container_height", String(Number(rootZoneHeight)));
        formData.append("container_unit", rootZoneUnit);
      }
      if (file) {
        formData.append("image", file);
        if (rootZoneImageQuality) {
          formData.append("image_quality", rootZoneImageQuality);
        }
      }

      await apiRequest(`/memory/plants/${plantId}/root-zone-observations`, {
        method: "POST",
        body: formData
      });
      form.reset();
      setRootZoneSummary("");
      setRootZoneVisibility("unknown");
      setRootZoneNotes("");
      setRootZoneDrainage("");
      setRootZoneWidth("");
      setRootZoneHeight("");
      setRootZoneUnit("cm");
      setRootZoneObservedAt(getLocalDateTimeValue());
      setRootZoneImageQuality("");
      setRootZoneImageSelected(false);
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSaving(false);
    }
  }

  function updateEvidenceField(field, value) {
    setEvidenceForm(current => ({ ...current, [field]: value }));
  }

  async function saveCareRecord(event) {
    event.preventDefault();
    setSaving(true);
    setActionError("");
    try {
      await apiRequest(`/care/${plantId}`, {
        method: "POST",
        body: JSON.stringify({
          action_type: careAction,
          observation: summary.trim(),
          notes: details.trim()
        })
      });
      setSummary("");
      setDetails("");
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function savePhoto(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.image.files[0];
    if (!file) {
      setPhotoError("Choose a JPG, PNG, or WEBP image first.");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setPhotoError("Choose a JPG, PNG, or WEBP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError("Image must be no larger than 5 MB.");
      return;
    }

    setPhotoSaving(true);
    setPhotoError("");
    const formData = new FormData();
    formData.append("image", file);
    try {
      await apiRequest(`/memory/plants/${plantId}/photos`, {
        method: "POST",
        body: formData
      });
      form.reset();
      setRevision(value => value + 1);
    } catch (error) {
      setPhotoError(error.message);
    } finally {
      setPhotoSaving(false);
    }
  }

  async function savePropagation(event) {
    event.preventDefault();
    setSaving(true);
    setActionError("");
    try {
      const startDate = new Date(propagationStartedAt);
      if (!Number.isFinite(startDate.getTime())) {
        throw new Error("Enter a valid propagation start date.");
      }
      await apiRequest(`/propagation/plants/${plantId}`, {
        method: "POST",
        body: JSON.stringify({
          parent_plant_id: propagationParentId ? Number(propagationParentId) : null,
          method: propagationMethod,
          status: propagationStatus,
          started_at: startDate.toISOString(),
          notes: propagationNotes.trim() || undefined
        })
      });
      setPropagationNotes("");
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function saveSoilSample(event) {
    event.preventDefault();
    setSaving(true);
    setActionError("");
    try {
      const sampledAt = new Date(soilSampleAt);
      if (!Number.isFinite(sampledAt.getTime())) {
        throw new Error("Enter a valid soil sample date.");
      }

      const hasPh = soilPh.trim() !== "";
      const phValue = hasPh ? Number(soilPh) : undefined;
      if (hasPh && (!Number.isFinite(phValue) || phValue < 0 || phValue > 14)) {
        throw new Error("Soil pH must be a number from 0 to 14.");
      }
      if (
        !soilMedium.trim() &&
        !soilTexture.trim() &&
        !soilDrainage.trim() &&
        !soilNotes.trim() &&
        !hasPh
      ) {
        throw new Error("Enter at least one soil detail or measurement.");
      }

      await apiRequest(`/soil/plants/${plantId}`, {
        method: "POST",
        body: JSON.stringify({
          sampled_at: sampledAt.toISOString(),
          medium: soilMedium.trim() || undefined,
          texture: soilTexture.trim() || undefined,
          drainage: soilDrainage.trim() || undefined,
          ph_value: phValue,
          ph_basis: hasPh ? soilPhBasis : undefined,
          ph_method: hasPh ? soilPhMethod.trim() || undefined : undefined,
          notes: soilNotes.trim() || undefined
        })
      });
      setSoilSampleAt(getLocalDateTimeValue());
      setSoilMedium("");
      setSoilTexture("");
      setSoilDrainage("");
      setSoilPh("");
      setSoilPhBasis("estimated");
      setSoilPhMethod("");
      setSoilNotes("");
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteSoilSample(sample) {
    if (!window.confirm("Delete this soil sample record?")) return;
    setSaving(true);
    setActionError("");
    try {
      await apiRequest(`/soil/${sample.id}`, { method: "DELETE" });
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function savePropagationStatus(event, record) {
    event.preventDefault();
    setSaving(true);
    setActionError("");
    try {
      const status = event.currentTarget.elements.status.value;
      const outcomeDate = event.currentTarget.elements.outcome_at.value;
      const parsedOutcomeDate = outcomeDate ? new Date(outcomeDate) : null;
      if (parsedOutcomeDate && !Number.isFinite(parsedOutcomeDate.getTime())) {
        throw new Error("Enter a valid propagation outcome date.");
      }
      await apiRequest(`/propagation/${record.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          outcome_at: parsedOutcomeDate ? parsedOutcomeDate.toISOString() : null
        })
      });
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function deletePropagation(record) {
    if (!window.confirm("Delete this propagation record? The child plant will remain in your collection.")) {
      return;
    }
    setSaving(true);
    setActionError("");
    try {
      await apiRequest(`/propagation/${record.id}`, { method: "DELETE" });
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleArchive() {
    setSaving(true);
    setActionError("");
    try {
      const result = await apiRequest(`/plants/${plantId}`, {
        method: "PUT",
        body: JSON.stringify({ status: plant.status === "archived" ? "active" : "archived" })
      });
      onPlantUpdated(result.plant);
      setRevision(value => value + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSaving(false);
    }
  }

  const heading = tabs.find(item => item.id === tab)?.label || "Plant memory";

  return (
    <section className="panel plant-memory">
      <header className="memory-header">
        <div>
          <p className="memory-eyebrow">PLANT DIGITAL PROFILE</p>
          <h2>{plant.name}</h2>
          <p className="memory-subtitle">
            {plant.species || "Species not recorded"} · Added {formatDateTime(plant.created_at, dateFormat)}
          </p>
        </div>
        <div className="memory-header-actions">
          <span className={`memory-status ${plant.status === "archived" ? "is-archived" : ""}`}>
            {plant.status || "active"}
          </span>
          <button type="button" className="memory-secondary-button" onClick={toggleArchive} disabled={saving}>
            {plant.status === "archived" ? <RefreshCw size={15} /> : <Archive size={15} />}
            {plant.status === "archived" ? "Restore plant" : "Archive plant"}
          </button>
        </div>
      </header>

      <nav className="memory-tabs" aria-label="Plant memory sections">
        {tabs.map(item => (
          <button
            type="button"
            key={item.id}
            className={tab === item.id ? "is-active" : ""}
            aria-current={tab === item.id ? "page" : undefined}
            onClick={() => {
              setTab(item.id);
              setActionError("");
              setPhotoError("");
            }}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {loading ? (
        <div className="memory-loading"><LoaderCircle size={20} className="memory-spin" /> Loading {heading.toLowerCase()}…</div>
      ) : data.error ? (
        <div className="memory-error" role="alert">{data.error}</div>
      ) : (
        <>
          {tab === "overview" && (
            <div className="memory-overview">
              <div className="memory-facts">
                <article>
                  <span>Species</span>
                  <strong>{plant.species || "Not recorded"}</strong>
                </article>
                <article>
                  <span>Location</span>
                  <strong>{plant.location || "Not recorded"}</strong>
                </article>
                <article>
                  <span>Watering interval</span>
                  <strong>{plant.watering_interval_days || 7} days</strong>
                </article>
                <article>
                  <span>Saved history</span>
                  <strong>{data.profile.counts.memoryEvents + data.profile.counts.careRecords + data.profile.counts.propagationRecords + data.profile.counts.soilSamples} records</strong>
                </article>
              </div>

              <div className="memory-summary-grid">
                <article className="memory-summary-card">
                  <span className="memory-card-kicker"><Sprout size={14} /> CURRENT RECORDED CONDITION</span>
                  {data.profile.latestHealth ? (
                    <>
                      <strong>{data.profile.latestHealth.event_data.healthStatus || "Assessment recorded"}</strong>
                      <p>{data.profile.latestHealth.summary}</p>
                      <small>{sourceLabels[data.profile.latestHealth.source_type]} · {formatDateTime(data.profile.latestHealth.occurred_at, dateFormat)}</small>
                    </>
                  ) : (
                    <p className="memory-empty">No health assessment has been recorded.</p>
                  )}
                </article>
                <article className="memory-summary-card">
                  <span className="memory-card-kicker"><Leaf size={14} /> LATEST DIAGNOSIS RECORD</span>
                  {data.profile.latestDiagnosis ? (
                    <>
                      <strong>{data.profile.latestDiagnosis.summary}</strong>
                      <p>{data.profile.latestDiagnosis.event_data.analysis?.limitations || "Review the recorded evidence and limitations."}</p>
                      <small>{sourceLabels[data.profile.latestDiagnosis.source_type]} · Confidence not provided</small>
                    </>
                  ) : (
                    <p className="memory-empty">No diagnosis has been recorded. Rule-based care guidance is not a diagnosis.</p>
                  )}
                </article>
              </div>

              <section className="memory-section">
                <div className="memory-section-heading">
                  <div><span className="memory-card-kicker">SUPPORTED BY SAVED RECORDS</span><h3>Memory insights</h3></div>
                </div>
                {data.profile.insights.length ? (
                  <div className="memory-insights">
                    {data.profile.insights.map(insight => (
                      <article key={insight.id}>
                        <strong>{insight.title}</strong>
                        <p>{insight.message}</p>
                        {insight.evidence.length > 0 && (
                          <small>Evidence: {insight.evidence.map(item => item.summary).join(" · ")}</small>
                        )}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="memory-empty">There is not enough recorded history to support a memory insight yet.</p>
                )}
              </section>

              <section className="memory-section">
                <div className="memory-section-heading">
                  <div><span className="memory-card-kicker">CHRONOLOGICAL RECORD</span><h3>Recent memory</h3></div>
                  <button type="button" className="memory-text-button" onClick={() => setTab("timeline")}>
                    View timeline <ArrowDown size={14} />
                  </button>
                </div>
                {events.length ? (
                  <div className="memory-event-list">
                  {events.slice(0, 5).map(event => <EventCard key={`${event.source_kind}-${event.id}`} event={event} dateFormat={dateFormat} plantId={plantId} onSaved={() => setRevision(value => value + 1)} />)}
                  </div>
                ) : (
                  <p className="memory-empty">No plant memory or care history has been recorded.</p>
                )}
              </section>
            </div>
          )}

          {tab === "photos" && (
            <div className="memory-section">
              <div className="memory-section-heading">
                <div><span className="memory-card-kicker">PRIVATE PLANT PHOTOS</span><h3>Photo journal</h3></div>
                <span className="memory-count">{photos.length} saved</span>
              </div>
              <form className="memory-upload-form" onSubmit={savePhoto}>
                <label className="memory-file-control">
                  <Upload size={17} />
                  <span>Add a plant photo</span>
                  <input name="image" type="file" accept="image/jpeg,image/png,image/webp" />
                </label>
                <button className="memory-primary-button" type="submit" disabled={photoSaving}>
                  {photoSaving ? <LoaderCircle size={15} className="memory-spin" /> : <Plus size={15} />}
                  {photoSaving ? "Saving…" : "Save photo"}
                </button>
              </form>
              {photoError && <p className="memory-error" role="alert">{photoError}</p>}
              {photos.length ? (
                <div className="memory-photo-grid">
                  {photos.map(photo => <PlantPhoto key={photo.id} plantId={plantId} photo={photo} dateFormat={dateFormat} />)}
                </div>
              ) : (
                <p className="memory-empty">No photos have been saved for this plant.</p>
              )}
            </div>
          )}

          {["timeline", "health", "diagnoses", "treatments", "growth", "observations", "evidence", "root-zone", "soil", "propagation", "care"].includes(tab) && (
            <div className="memory-section">
              <div className="memory-section-heading">
                <div><span className="memory-card-kicker">RECORDED PLANT HISTORY</span><h3>{heading}</h3></div>
                <span className="memory-count">
                  {tab === "propagation"
                    ? propagationRecords.length
                    : tab === "soil" ? soilSamples.length : events.length} shown
                </span>
              </div>

              {tab === "soil" && (
                <>
                  <p className="memory-form-note">
                    Soil details are owner-reported records. A blank field means unknown; no lab result or soil diagnosis is inferred.
                  </p>
                  <form className="memory-record-form" onSubmit={saveSoilSample}>
                    <label>
                      Sample date and time
                      <input
                        type="datetime-local"
                        value={soilSampleAt}
                        onChange={event => setSoilSampleAt(event.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Growing medium (optional)
                      <input
                        value={soilMedium}
                        onChange={event => setSoilMedium(event.target.value)}
                        maxLength={120}
                        placeholder="For example, potting mix"
                      />
                    </label>
                    <label>
                      Texture or structure (optional)
                      <input
                        value={soilTexture}
                        onChange={event => setSoilTexture(event.target.value)}
                        maxLength={120}
                        placeholder="As observed or reported"
                      />
                    </label>
                    <label>
                      Drainage notes (optional)
                      <input
                        value={soilDrainage}
                        onChange={event => setSoilDrainage(event.target.value)}
                        maxLength={500}
                      />
                    </label>
                    <label>
                      Soil pH (optional)
                      <input
                        type="number"
                        min="0"
                        max="14"
                        step="any"
                        value={soilPh}
                        onChange={event => {
                          const value = event.target.value;
                          setSoilPh(value);
                          if (!value.trim()) {
                            setSoilPhBasis("estimated");
                            setSoilPhMethod("");
                          }
                        }}
                      />
                    </label>
                    {soilPh.trim() && (
                      <>
                        <label>
                          pH basis
                          <select value={soilPhBasis} onChange={event => setSoilPhBasis(event.target.value)}>
                            <option value="estimated">Estimated</option>
                            <option value="measured">Reported as measured</option>
                          </select>
                        </label>
                        <label>
                          pH method (optional)
                          <input
                            value={soilPhMethod}
                            onChange={event => setSoilPhMethod(event.target.value)}
                            maxLength={120}
                            placeholder="For example, handheld meter"
                          />
                        </label>
                      </>
                    )}
                    <label>
                      Notes (optional)
                      <input
                        value={soilNotes}
                        onChange={event => setSoilNotes(event.target.value)}
                        maxLength={2000}
                      />
                    </label>
                    <button className="memory-primary-button" type="submit" disabled={saving}>
                      <Plus size={15} /> {saving ? "Saving…" : "Record soil sample"}
                    </button>
                  </form>
                  {soilSamples.length ? (
                    <div className="memory-event-list">
                      {soilSamples.map(sample => (
                        <article className="memory-event" key={sample.id}>
                          <span className="memory-event-icon"><Leaf size={17} /></span>
                          <div className="memory-event-content">
                            <div className="memory-event-heading">
                              <strong>{sample.medium || "Soil sample"}</strong>
                              <time><Clock3 size={13} /> {formatDateTime(sample.sampled_at, dateFormat)}</time>
                            </div>
                            {sample.texture && <p>Texture: {sample.texture}</p>}
                            {sample.drainage && <p>Drainage: {sample.drainage}</p>}
                            {sample.ph_value !== null && (
                              <p>
                                Soil pH: {sample.ph_value} · {sample.ph_basis}
                                {sample.ph_method ? ` · Method: ${sample.ph_method}` : ""}
                              </p>
                            )}
                            {sample.notes && <p>{sample.notes}</p>}
                            <div className="memory-event-meta"><span>User reported</span></div>
                            <button
                              type="button"
                              className="memory-secondary-button"
                              onClick={() => deleteSoilSample(sample)}
                              disabled={saving}
                            >
                              <Trash2 size={14} /> Delete soil sample
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="memory-empty">No soil samples have been recorded yet.</p>
                  )}
                </>
              )}

              {tab === "care" && (
                <form className="memory-record-form" onSubmit={saveCareRecord}>
                  <label>
                    Care activity
                    <select value={careAction} onChange={event => setCareAction(event.target.value)}>
                      <option value="watering">Watering</option>
                      <option value="fertilizing">Fertilizing</option>
                      <option value="pruning">Pruning</option>
                      <option value="repotting">Repotting</option>
                      <option value="observation">General observation</option>
                    </select>
                  </label>
                  <label>
                    Observation
                    <input value={summary} onChange={event => setSummary(event.target.value)} maxLength={500} placeholder="What did you observe?" />
                  </label>
                  <label>
                    Notes
                    <input value={details} onChange={event => setDetails(event.target.value)} maxLength={2000} placeholder="Optional details" />
                  </label>
                  <button className="memory-primary-button" type="submit" disabled={saving}>
                    <Check size={15} /> {saving ? "Saving…" : "Record care"}
                  </button>
                </form>
              )}

              {tab === "root-zone" && (
                <>
                  <p className="memory-form-note">
                    These are your observations, not a root-health assessment. The app does not infer unseen roots, moisture, disease, or container dimensions from images. Dimensions are user-entered; optional photos stay private and are not sent to AI.
                  </p>
                  <form className="memory-record-form" onSubmit={saveRootZoneObservation}>
                    <label>
                      Observed date and time
                      <input
                        type="datetime-local"
                        value={rootZoneObservedAt}
                        onChange={event => setRootZoneObservedAt(event.target.value)}
                        required
                      />
                    </label>
                    <label>
                      What did you observe?
                      <input
                        value={rootZoneSummary}
                        onChange={event => setRootZoneSummary(event.target.value)}
                        maxLength={500}
                        required
                        placeholder="Briefly describe the inspection"
                      />
                    </label>
                    <label>
                      Root visibility
                      <select
                        value={rootZoneVisibility}
                        onChange={event => setRootZoneVisibility(event.target.value)}
                        required
                      >
                        <option value="unknown">Not recorded</option>
                        <option value="visible">Roots visible</option>
                        <option value="partially_visible">Some roots visible</option>
                        <option value="not_visible">Roots not visible</option>
                      </select>
                    </label>
                    <label>
                      Root observations (optional)
                      <input
                        value={rootZoneNotes}
                        onChange={event => setRootZoneNotes(event.target.value)}
                        maxLength={2000}
                        placeholder="Describe only what you observed"
                      />
                    </label>
                    <label>
                      Drainage observations (optional)
                      <input
                        value={rootZoneDrainage}
                        onChange={event => setRootZoneDrainage(event.target.value)}
                        maxLength={500}
                      />
                    </label>
                    <div className="memory-measurement">
                      <label>
                        Container width (optional)
                        <input
                          type="number"
                          min="0.1"
                          max="500"
                          step="any"
                          value={rootZoneWidth}
                          onChange={event => setRootZoneWidth(event.target.value)}
                        />
                      </label>
                      <label>
                        Container height (optional)
                        <input
                          type="number"
                          min="0.1"
                          max="500"
                          step="any"
                          value={rootZoneHeight}
                          onChange={event => setRootZoneHeight(event.target.value)}
                        />
                      </label>
                      <label>
                        Dimension unit
                        <select value={rootZoneUnit} onChange={event => setRootZoneUnit(event.target.value)}>
                          <option value="cm">cm</option>
                          <option value="in">in</option>
                        </select>
                      </label>
                    </div>
                    <label>
                      Root or container photo (optional)
                      <input
                        name="image"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={event => {
                          const selected = Boolean(event.target.files?.[0]);
                          setRootZoneImageSelected(selected);
                          if (!selected) setRootZoneImageQuality("");
                        }}
                      />
                    </label>
                    {rootZoneImageSelected && (
                      <label>
                        Your image-quality description (optional)
                        <select
                          value={rootZoneImageQuality}
                          onChange={event => setRootZoneImageQuality(event.target.value)}
                        >
                          <option value="">Not recorded</option>
                          <option value="clear">Clear</option>
                          <option value="partly_clear">Partly clear</option>
                          <option value="unclear">Unclear</option>
                        </select>
                      </label>
                    )}
                    <button className="memory-primary-button" type="submit" disabled={saving || !rootZoneSummary.trim()}>
                      <Plus size={15} /> {saving ? "Saving…" : "Record root-zone observation"}
                    </button>
                  </form>
                </>
              )}

              {tab === "propagation" && (
                <>
                  <p className="memory-form-note">
                    Record propagation attempts and actual outcomes. A blank parent means the source plant is not recorded.
                  </p>
                  <form className="memory-record-form" onSubmit={savePropagation}>
                    <label>
                      Propagation method
                      <select value={propagationMethod} onChange={event => setPropagationMethod(event.target.value)}>
                        <option value="seed">Seed</option>
                        <option value="cutting">Cutting</option>
                        <option value="division">Division</option>
                        <option value="air_layering">Air layering</option>
                        <option value="offset">Offset</option>
                        <option value="grafting">Grafting</option>
                        <option value="tissue_culture">Tissue culture</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label>
                      Parent plant (optional)
                      <select value={propagationParentId} onChange={event => setPropagationParentId(event.target.value)}>
                        <option value="">Not recorded</option>
                        {plants.filter(item => item.id !== plantId).map(item => (
                          <option key={item.id} value={item.id}>{item.name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Start date and time
                      <input
                        type="datetime-local"
                        value={propagationStartedAt}
                        onChange={event => setPropagationStartedAt(event.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Recorded result
                      <select value={propagationStatus} onChange={event => setPropagationStatus(event.target.value)}>
                        <option value="in_progress">In progress</option>
                        <option value="survived">Survived</option>
                        <option value="failed">Failed</option>
                        <option value="unknown">Unknown</option>
                      </select>
                    </label>
                    <label>
                      Notes
                      <input value={propagationNotes} onChange={event => setPropagationNotes(event.target.value)} maxLength={2000} placeholder="Optional medium or conditions" />
                    </label>
                    <button className="memory-primary-button" type="submit" disabled={saving}>
                      <Plus size={15} /> {saving ? "Saving…" : "Record propagation"}
                    </button>
                  </form>
                  {propagationRecords.length ? (
                    <div className="memory-event-list">
                      {propagationRecords.map(record => (
                        <article className="memory-event" key={record.id}>
                          <span className="memory-event-icon"><Sprout size={17} /></span>
                          <div className="memory-event-content">
                            <div className="memory-event-heading">
                              <strong>{record.parent_name ? `${record.parent_name} → ${record.child_name}` : record.child_name}</strong>
                              <time><Clock3 size={13} /> {formatDateTime(record.started_at, dateFormat)}</time>
                            </div>
                            <p>{record.method.replaceAll("_", " ")} · {record.status.replaceAll("_", " ")}</p>
                            {record.notes && <p>{record.notes}</p>}
                            {record.outcome_at && <small>Outcome recorded {formatDateTime(record.outcome_at, dateFormat)}</small>}
                            <form className="memory-record-form" onSubmit={event => savePropagationStatus(event, record)}>
                              <label>
                                Update recorded result
                                <select name="status" defaultValue={record.status}>
                                  <option value="in_progress">In progress</option>
                                  <option value="survived">Survived</option>
                                  <option value="failed">Failed</option>
                                  <option value="unknown">Unknown</option>
                                </select>
                              </label>
                              <label>
                                Outcome date (optional)
                                <input name="outcome_at" type="datetime-local" />
                              </label>
                              <button className="memory-secondary-button" type="submit" disabled={saving}>
                                {saving ? "Saving…" : "Save result"}
                              </button>
                            </form>
                            <button
                              className="memory-text-button"
                              type="button"
                              onClick={() => deletePropagation(record)}
                              disabled={saving}
                            >
                              <Trash2 size={14} /> Delete propagation record
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="memory-empty">No propagation records yet.</p>
                  )}
                </>
              )}

              {(tab === "timeline" || tab === "growth" || tab === "observations") && (
                <form className="memory-record-form" onSubmit={saveMemoryEvent}>
                  {tab === "observations" && (
                    <label>
                      Record type
                      <select value={recordType} onChange={event => setRecordType(event.target.value)}>
                        <option value="observation">Plant observation</option>
                        <option value="environmental_observation">Environmental observation</option>
                      </select>
                    </label>
                  )}
                  {tab === "growth" && (
                    <p className="memory-form-note">Growth entries are user-reported milestones, not automated measurements.</p>
                  )}
                  <label>
                    {tab === "growth" ? "Milestone" : "Observation"}
                    <input value={summary} onChange={event => setSummary(event.target.value)} maxLength={500} required placeholder={tab === "growth" ? "Describe the growth milestone" : "What changed or did you notice?"} />
                  </label>
                  <label>
                    Details
                    <input value={details} onChange={event => setDetails(event.target.value)} maxLength={2000} placeholder="Optional context" />
                  </label>
                  <label>
                    Observed date and time (optional)
                    <input type="datetime-local" value={observedAt} onChange={event => setObservedAt(event.target.value)} />
                  </label>
                  {tab === "growth" && (
                    <>
                      <label>
                        Reported lifecycle stage (optional)
                        <select value={reportedStage} onChange={event => setReportedStage(event.target.value)}>
                          <option value="">Not specified</option>
                          <option value="germination">Germination</option>
                          <option value="seedling">Seedling</option>
                          <option value="vegetative">Vegetative growth</option>
                          <option value="budding">Budding</option>
                          <option value="flowering">Flowering</option>
                          <option value="fruiting">Fruiting</option>
                          <option value="dormancy">Dormancy</option>
                          <option value="senescence">Senescence</option>
                          <option value="propagation">Propagation</option>
                          <option value="other">Other</option>
                        </select>
                      </label>
                      <div className="memory-measurement">
                        <label>
                          Measurement value (optional)
                          <input type="number" step="any" value={measurementValue} onChange={event => setMeasurementValue(event.target.value)} />
                        </label>
                        <label>
                          Unit
                          <input value={measurementUnit} onChange={event => setMeasurementUnit(event.target.value)} maxLength={30} placeholder="cm, leaves…" />
                        </label>
                      </div>
                    </>
                  )}
                  {tab === "observations" && (
                    <label>
                      Observation context
                      <select value={observationContext} onChange={event => setObservationContext(event.target.value)}>
                        <option value="general">General</option>
                        <option value="leaf_movement">Leaf movement</option>
                        <option value="light_response">Light response</option>
                        <option value="flowering">Flowering</option>
                        <option value="seasonal_change">Seasonal change</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                  )}
                  {tab === "observations" && recordType === "environmental_observation" && (
                    <>
                      <p className="memory-form-note">These are owner-reported entries; no sensor is read and values are not converted or interpreted.</p>
                      <label>
                        Measurement type
                        <select value={measurementType} onChange={event => setMeasurementType(event.target.value)}>
                          <option value="air_temperature">Air temperature</option>
                          <option value="relative_humidity">Relative humidity</option>
                          <option value="light_intensity">Light intensity</option>
                          <option value="soil_moisture">Soil moisture</option>
                          <option value="soil_ph">Soil pH</option>
                          <option value="water_ph">Water pH</option>
                          <option value="water_conductivity">Water electrical conductivity</option>
                          <option value="other">Other</option>
                        </select>
                      </label>
                      <div className="memory-measurement">
                        <label>
                          Value (optional)
                          <input type="number" step="any" value={measurementValue} onChange={event => setMeasurementValue(event.target.value)} />
                        </label>
                        <label>
                          Unit as recorded
                          <input value={measurementUnit} onChange={event => setMeasurementUnit(event.target.value)} maxLength={30} placeholder="°C, %, lux…" />
                        </label>
                      </div>
                      <label>
                        Basis
                        <select value={measurementKind} onChange={event => setMeasurementKind(event.target.value)}>
                          <option value="estimated">Estimated</option>
                          <option value="measured">Reported as measured</option>
                        </select>
                      </label>
                      <label>
                        Method (optional)
                        <input value={measurementMethod} onChange={event => setMeasurementMethod(event.target.value)} maxLength={120} placeholder="For example, handheld meter" />
                      </label>
                    </>
                  )}
                  <button className="memory-primary-button" type="submit" disabled={saving || !summary.trim()}>
                    <Plus size={15} /> {saving ? "Saving…" : "Save record"}
                  </button>
                </form>
              )}

              {tab === "evidence" && (
                <>
                  <p className="memory-form-note">
                    Save a personal research note with a source you provide. Entries and source details are not independently verified, licensed, or used to generate AI advice.
                  </p>
                  <form className="memory-record-form" onSubmit={saveMemoryEvent}>
                    <label>
                      Claim summary in your own words
                      <input
                        value={summary}
                        onChange={event => setSummary(event.target.value)}
                        maxLength={500}
                        required
                      />
                    </label>
                    <label>
                      Subject type
                      <select
                        value={evidenceForm.subject_type}
                        onChange={event => updateEvidenceField("subject_type", event.target.value)}
                      >
                        <option value="species">Species</option>
                        <option value="family">Family</option>
                        <option value="disease">Disease</option>
                        <option value="pest">Pest</option>
                        <option value="symptom">Symptom</option>
                        <option value="nutrient">Nutrient</option>
                        <option value="soil">Soil</option>
                        <option value="treatment">Treatment</option>
                        <option value="environmental_requirement">Environmental requirement</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label>
                      Subject
                      <input
                        value={evidenceForm.subject_name}
                        onChange={event => updateEvidenceField("subject_name", event.target.value)}
                        maxLength={160}
                        required
                      />
                    </label>
                    <label>
                      Relationship as you understand it
                      <select
                        value={evidenceForm.relationship}
                        onChange={event => updateEvidenceField("relationship", event.target.value)}
                      >
                        <option value="describes">Describes</option>
                        <option value="associated_with">Associated with</option>
                        <option value="symptom_of">Symptom of</option>
                        <option value="affects">Affects</option>
                        <option value="treatment_for">Treatment for</option>
                        <option value="requirement_of">Requirement of</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label>
                      Note type
                      <select
                        value={evidenceForm.evidence_kind}
                        onChange={event => updateEvidenceField("evidence_kind", event.target.value)}
                      >
                        <option value="reference">Reference</option>
                        <option value="research_finding">Research finding</option>
                        <option value="guidance">Guidance</option>
                        <option value="hypothesis">Hypothesis</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                    <label>
                      Source title
                      <input
                        value={evidenceForm.source_title}
                        onChange={event => updateEvidenceField("source_title", event.target.value)}
                        maxLength={240}
                        required
                      />
                    </label>
                    <label>
                      Publisher / author
                      <input
                        value={evidenceForm.source_publisher}
                        onChange={event => updateEvidenceField("source_publisher", event.target.value)}
                        maxLength={160}
                        required
                      />
                    </label>
                    <label>
                      Source URL (HTTPS)
                      <input
                        type="url"
                        value={evidenceForm.source_url}
                        onChange={event => updateEvidenceField("source_url", event.target.value)}
                        maxLength={2048}
                        placeholder="https://..."
                        required
                      />
                    </label>
                    <label>
                      Publication date (optional)
                      <input
                        type="date"
                        value={evidenceForm.source_published_at}
                        onChange={event => updateEvidenceField("source_published_at", event.target.value)}
                      />
                    </label>
                    <label>
                      Date you checked the source (optional)
                      <input
                        type="date"
                        value={evidenceForm.source_checked_at}
                        onChange={event => updateEvidenceField("source_checked_at", event.target.value)}
                      />
                    </label>
                    <label>
                      Version (optional)
                      <input
                        value={evidenceForm.source_version}
                        onChange={event => updateEvidenceField("source_version", event.target.value)}
                        maxLength={120}
                      />
                    </label>
                    <label>
                      Region (optional)
                      <input
                        value={evidenceForm.source_region}
                        onChange={event => updateEvidenceField("source_region", event.target.value)}
                        maxLength={160}
                      />
                    </label>
                    <label>
                      License information (optional, unverified)
                      <input
                        value={evidenceForm.source_license}
                        onChange={event => updateEvidenceField("source_license", event.target.value)}
                        maxLength={160}
                      />
                    </label>
                    <label>
                      Limitations / uncertainty (optional)
                      <input
                        value={evidenceForm.limitations}
                        onChange={event => updateEvidenceField("limitations", event.target.value)}
                        maxLength={1000}
                      />
                    </label>
                    <label>
                      Additional personal context (optional)
                      <input
                        value={details}
                        onChange={event => setDetails(event.target.value)}
                        maxLength={2000}
                      />
                    </label>
                    <button className="memory-primary-button" type="submit" disabled={saving || !summary.trim()}>
                      <Plus size={15} /> {saving ? "Saving…" : "Save research note"}
                    </button>
                  </form>
                  <form
                    className="memory-record-form"
                    onSubmit={event => {
                      event.preventDefault();
                      setEvidenceSearch(evidenceSearchInput.trim());
                    }}
                  >
                    <label>
                      Search notes and citation metadata
                      <input
                        type="search"
                        value={evidenceSearchInput}
                        onChange={event => setEvidenceSearchInput(event.target.value)}
                        maxLength={100}
                      />
                    </label>
                    <button className="memory-secondary-button" type="submit">Search</button>
                    {evidenceSearch && (
                      <button
                        className="memory-secondary-button"
                        type="button"
                        onClick={() => {
                          setEvidenceSearchInput("");
                          setEvidenceSearch("");
                        }}
                      >
                        Clear search
                      </button>
                    )}
                  </form>
                </>
              )}

              {tab === "treatments" && (
                <form className="memory-record-form" onSubmit={saveMemoryEvent}>
                  <label>
                    Treatment record
                    <select
                      value={treatmentRecordType}
                      onChange={event => setTreatmentRecordType(event.target.value)}
                    >
                      <option value="treatment_performed">Record treatment performed</option>
                      <option value="treatment_outcome">Record treatment outcome</option>
                    </select>
                  </label>
                  <label>
                    {treatmentRecordType === "treatment_outcome" ? "Reported result" : "Treatment performed"}
                    <input value={summary} onChange={event => setSummary(event.target.value)} maxLength={500} required placeholder="Describe what actually happened" />
                  </label>
                  <label>
                    Details
                    <input value={details} onChange={event => setDetails(event.target.value)} maxLength={2000} placeholder="Optional details" />
                  </label>
                  {treatmentRecordType === "treatment_outcome" && (
                    <>
                      <label>
                        Related treatment
                        <select value={relatedEventId} onChange={event => setRelatedEventId(event.target.value)} required>
                          <option value="">Select a recorded treatment</option>
                          {treatmentEvents.map(item => (
                            <option key={item.id} value={item.id}>{item.summary}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Outcome reported
                        <select value={outcome} onChange={event => setOutcome(event.target.value)}>
                          <option value="improved">Improved</option>
                          <option value="no_change">No change</option>
                          <option value="worsened">Worsened</option>
                          <option value="unclear">Unclear</option>
                        </select>
                      </label>
                      {!treatmentEvents.length && (
                        <p className="memory-form-note">Record a treatment first to link an outcome.</p>
                      )}
                    </>
                  )}
                  <button
                    className="memory-primary-button"
                    type="submit"
                    disabled={saving || !summary.trim() || (treatmentRecordType === "treatment_outcome" && !relatedEventId)}
                  >
                    <Plus size={15} /> {saving ? "Saving…" : "Save treatment record"}
                  </button>
                </form>
              )}

              {actionError && <p className="memory-error" role="alert">{actionError}</p>}
              {!["propagation", "soil"].includes(tab) && (events.length ? (
                <div className="memory-event-list">
                  {events.map(event => {
                    if (tab !== "root-zone") {
                      return <EventCard key={`${event.source_kind}-${event.id}`} event={event} dateFormat={dateFormat} plantId={plantId} onSaved={() => setRevision(value => value + 1)} />;
                    }
                    const attachedPhoto = photos.find(photo => photo.id === event.photo_id);
                    return (
                      <div key={`${event.source_kind}-${event.id}`}>
                        <EventCard event={event} dateFormat={dateFormat} plantId={plantId} onSaved={() => setRevision(value => value + 1)} />
                        {attachedPhoto && (
                          <PlantPhoto plantId={plantId} photo={attachedPhoto} dateFormat={dateFormat} />
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="memory-empty">
                  {tab === "root-zone"
                    ? "No root-zone observations have been recorded yet."
                    : `No ${heading.toLowerCase()} have been recorded yet.`}
                </p>
              ))}
              {data.hasMore && (
                <button type="button" className="memory-load-more" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? <LoaderCircle size={16} className="memory-spin" /> : <ArrowDown size={16} />}
                  {loadingMore ? "Loading…" : "Load older records"}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {actionError && !loading && <p className="memory-error" role="alert">{actionError}</p>}
    </section>
  );
}

export default PlantMemory;
