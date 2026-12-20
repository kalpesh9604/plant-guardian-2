import { useEffect, useState } from "react";
import { apiBlob, apiRequest } from "../services/api";

function Thumbnail({ plantId, photo }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    apiBlob(`/memory/plants/${plantId}/photos/${photo.id}/content`, { signal: controller.signal })
      .then(blob => {
        if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }
      }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [plantId, photo.id]);
  return <figure>{url ? <img src={url} alt="Saved plant appearance" /> : <p>{error || "Loading photo…"}</p>}
    <figcaption>{photo.created_at}</figcaption></figure>;
}

export default function TwinVisualHistory({ plantId, onCompare }) {
  const [photos, setPhotos] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(`/memory/plants/${plantId}/photos`, { signal: controller.signal })
      .then(data => setPhotos(data.photos.slice(0, 3).reverse()))
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [plantId]);
  return <section className="intelligence-section"><h3>Visual history</h3>
    {error ? <p role="alert">{error}</p> : !photos ? <p role="status">Loading saved photos…</p> :
      photos.length ? <div className="intelligence-grid">{photos.map(photo => <Thumbnail key={photo.id} plantId={plantId} photo={photo} />)}</div>
        : <p>No saved photos yet.</p>}
    {photos?.length >= 2 && <button type="button" onClick={onCompare}>Compare saved photos</button>}
  </section>;
}
