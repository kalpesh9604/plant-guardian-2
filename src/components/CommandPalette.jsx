import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Command, Leaf, Search, X } from "lucide-react";

function CommandPalette({ open, onClose, navigation, plants, onNavigate, onSelectPlant }) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);

  const results = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const sections = navigation.map(item => ({
      ...item,
      type: "section",
      id: item.label,
      description: "Open workspace"
    }));
    const plantItems = plants.map(plant => ({
      label: plant.name,
      id: plant.id,
      type: "plant",
      description: plant.species || plant.location || "Open plant profile",
      Icon: Leaf
    }));
    return [...sections, ...plantItems].filter(item =>
      !normalizedQuery ||
      item.label.toLowerCase().includes(normalizedQuery) ||
      item.description.toLowerCase().includes(normalizedQuery)
    );
  }, [navigation, plants, query]);

  const selectedIndex = Math.min(activeIndex, Math.max(0, results.length - 1));

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  if (!open) return null;

  function choose(item) {
    if (!item) return;
    closePalette();
    if (item.type === "plant") onSelectPlant(item.id);
    else onNavigate(item.label);
  }

  function closePalette() {
    setQuery("");
    setActiveIndex(0);
    onClose();
  }

  function handleKeyDown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(index => (index + 1) % Math.max(results.length, 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(index => (index - 1 + Math.max(results.length, 1)) % Math.max(results.length, 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(results[selectedIndex]);
    } else if (event.key === "Escape") {
      closePalette();
    }
  }

  return (
    <div className="command-backdrop" onMouseDown={event => {
      if (event.target === event.currentTarget) closePalette();
    }}>
      <section
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-title"
        onKeyDown={handleKeyDown}
      >
        <h2 className="sr-only" id="command-title">Search workspace</h2>
        <div className="command-search">
          <Search size={19} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search pages and plants..."
            aria-label="Search pages and plants"
          />
          <kbd>ESC</kbd>
          <button type="button" className="command-close" aria-label="Close search" onClick={closePalette}>
            <X size={17} />
          </button>
        </div>
        <div className="command-results">
          <p className="command-results-label">{query ? "MATCHING RESULTS" : "QUICK NAVIGATION"}</p>
          {results.length ? results.map((item, index) => {
            const Icon = item.Icon || item.icon || Command;
            return (
              <button
                type="button"
                className={`command-result ${index === selectedIndex ? "command-result-active" : ""}`}
                key={`${item.type}-${item.id}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(item)}
              >
                <span className="command-result-icon"><Icon size={17} /></span>
                <span className="command-result-copy">
                  <strong>{item.label}</strong>
                  <small>{item.description}</small>
                </span>
                <ArrowRight size={15} className="command-result-arrow" />
              </button>
            );
          }) : (
            <p className="command-no-results">No matching pages or plants.</p>
          )}
        </div>
        <div className="command-hint"><span><kbd>Up</kbd><kbd>Down</kbd> to navigate</span><span><kbd>Enter</kbd> to open</span></div>
      </section>
    </div>
  );
}

export default CommandPalette;
