import { useState } from "react";
import { Search, LocateFixed } from "lucide-react";
import { searchPlaces } from "../services/mlService";

const COORD = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/;

export default function HistorySearch({ onChange }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const pick = (place) => {
    onChange(place);
    setResults([]);
    setMsg(null);
    setQuery("");
  };

  const search = async () => {
    const q = query.trim();
    if (!q) return;
    const m = q.match(COORD);
    if (m) return pick({ lat: Number(m[1]), lon: Number(m[2]), label: `${m[1]}, ${m[2]}` });
    setBusy(true);
    setMsg(null);
    try {
      const found = await searchPlaces(q);
      setResults(found.slice(0, 5));
      if (!found.length) setMsg("No places found. Try another name.");
    } catch {
      setMsg("Place search failed.");
    }
    setBusy(false);
  };

  const detect = () => {
    if (!("geolocation" in navigator)) return setMsg("Location is not supported by this browser.");
    setBusy(true);
    setMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false);
        pick({ lat: pos.coords.latitude, lon: pos.coords.longitude, label: "My current location" });
      },
      () => {
        setBusy(false);
        setMsg("Could not get your location. Allow location access or search a place.");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div>
      <div className="ui-search">
        <div className="ui-search-box">
          <Search size={18} />
          <input
            placeholder="Search location (city, area or landmark)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && search()}
          />
          <button type="button" className="ui-btn" onClick={search} disabled={busy}>
            {busy ? "..." : "Search"}
          </button>
        </div>
        <button type="button" className="ui-btn" onClick={detect} disabled={busy}>
          <LocateFixed size={16} /> Detect Current Location
        </button>
      </div>
      {results.length > 0 && (
        <div className="ui-results">
          {results.map((p, i) => (
            <button key={`${p.lat}-${p.lon}-${i}`} onClick={() => pick(p)}>
              {p.label || `${p.lat}, ${p.lon}`}
            </button>
          ))}
        </div>
      )}
      {msg && <p className="ui-muted ui-error" style={{ marginTop: 8 }}>{msg}</p>}
    </div>
  );
}