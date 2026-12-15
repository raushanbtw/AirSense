import { Search, LocateFixed } from "lucide-react";
import usePlaceSearch from "../hooks/usePlaceSearch";

export default function HistorySearch({ onChange }) {
  const s = usePlaceSearch(onChange);
  return (
    <div>
      <div className="ui-search">
        <div className="ui-search-box">
          <Search size={18} />
          <input
            placeholder="Search location (city, area or landmark)"
            value={s.query}
            onChange={(e) => s.setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && s.submit()}
          />
          <button
            type="button"
            className="ui-btn loc-btn"
            onClick={s.detect}
            disabled={s.busy}
            title="Detect current location"
            aria-label="Detect current location"
          >
            <LocateFixed size={16} />
            <span className="loc-text">{s.busy ? "..." : "Detect Current Location"}</span>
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