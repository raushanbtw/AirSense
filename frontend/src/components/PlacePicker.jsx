import { Search, LocateFixed } from "lucide-react";
import usePlaceSearch from "../hooks/usePlaceSearch";

export default function PlacePicker({ label, value, onChange }) {
  const s = usePlaceSearch(onChange);
  return (
    <div>
      <strong>{label}</strong>
      <div className="ui-muted" style={{ margin: "2px 0 8px" }}>
        {value ? value.label : "Not set"}
      </div>
      <div className="ui-search">
        <div className="ui-search-box">
          <Search size={18} />
          <input
            placeholder="Place name, or 25.61, 85.14 + Enter"
            value={s.query}
            onChange={(e) => s.setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && s.submit()}
          />
          <button
            type="button"
            className="ui-btn loc-btn"
            onClick={s.detect}
            disabled={s.busy}
            title="Use my location"
            aria-label="Use my location"
          >
            <LocateFixed size={16} />
            <span className="loc-text">{s.busy ? "..." : "My location"}</span>
          </button>
        </div>
      </div>
      {s.results.length > 0 && (
        <div className="ui-results">
          {s.results.map((p, i) => (
            <button type="button" key={`${p.lat}-${p.lon}-${i}`} onClick={() => s.pick(p)}>
              {p.label || `${p.lat}, ${p.lon}`}
            </button>
          ))}
        </div>
      )}
      {s.msg && <p className="ui-muted ui-error" style={{ marginTop: 8 }}>{s.msg}</p>}
    </div>
  );
}