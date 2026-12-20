import { useEffect, useRef, useState } from "react";
import { Leaf, Pencil, Trash2 } from "lucide-react";
import { apiBlob, apiRequest } from "../services/api";
import "./PlantCard.css";

export default function PlantCard({ plant, selected, onSelect, onEdit, onRemove }) {
  const card = useRef(null);
  const frame = useRef(0);
  const [photo, setPhoto] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "", observer;
    async function load() {
      try {
        const result = await apiRequest(`/memory/plants/${plant.id}/photos`, { signal: controller.signal });
        if (!result.photos?.length) return;
        const blob = await apiBlob(`/memory/plants/${plant.id}/photos/${result.photos[0].id}/content`, { signal: controller.signal });
        if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setPhoto(objectUrl); }
      } catch { /* The botanical illustration remains available without a photo. */ }
    }
    if (typeof IntersectionObserver === "function") {
      observer = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting)) { observer.disconnect(); load(); }
      });
      observer.observe(card.current);
    } else load();
    return () => { controller.abort(); observer?.disconnect(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [plant.id]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  function move(event) {
    if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = card.current, rect = el.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, (event.clientX - rect.left) / rect.width * 2 - 1));
    const y = Math.max(-1, Math.min(1, (event.clientY - rect.top) / rect.height * 2 - 1));
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.style.setProperty("--tilt-x", (-y * 4) + "deg");
      el.style.setProperty("--tilt-y", (x * 4) + "deg");
    });
  }
  function reset() {
    cancelAnimationFrame(frame.current);
    card.current?.style.setProperty("--tilt-x", "0deg");
    card.current?.style.setProperty("--tilt-y", "0deg");
  }
  return <article ref={card} className="botanical-card" onPointerMove={move} onPointerLeave={reset}>
    <div className="botanical-card-art">{photo ? <img src={photo} alt={`Saved photo of ${plant.name}`} /> : <Leaf size={58} strokeWidth={1.1} />}</div>
    <div className="botanical-card-copy"><h4>{plant.name}</h4><p>{plant.species || "Species unknown"}</p>
      <small>{plant.location || "Location unknown"}{selected && " · Selected"}</small></div>
    <div className="botanical-card-actions">
      <button type="button" disabled={selected} onClick={onSelect}>{selected ? "Selected" : "Select Plant"}</button>
      <button type="button" onClick={onEdit} aria-label={`Edit ${plant.name}`}><Pencil size={16} /> Edit</button>
      <button type="button" onClick={onRemove} aria-label={`Remove ${plant.name}`}><Trash2 size={16} /> Remove</button>
    </div>
  </article>;
}
