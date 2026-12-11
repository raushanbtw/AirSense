import { useEffect, useRef, useState } from "react";
import { Search, LocateFixed } from "lucide-react";
import { searchPlaces } from "../services/mlService";

const COORD = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/;

export default function PlacePicker({ label, value, onChange }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0); // ignores outdated responses

  const pick = (place) => {
    reqId.current++; // cancel any pending search
    onChange(place);
    setResults([]);
    setMsg(null);
    setQuery("");
    setBusy(false);
  };

  const runSearch = async (q) => {
    const id = ++reqId.current;
    setBusy(true);
    setMsg(null);
    try {
      const found = await searchPlaces(q);
      if (id !== reqId.current) return; // a newer search started
      setResults(found.slice(0, 5));
      if (!found.length) setMsg("No places found. Try another name.");
    } catch {
      if (id !== reqId.current) return;
      setMsg("Place search failed.");
    }
    setBusy(false);
  };

  // search automatically while typing (300 ms after the last keystroke)
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || COORD.test(q)) {
      setResults([]);
      setMsg(null);
      return;
    }
    const timer = setTimeout(() => runSearch(q), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Enter / Search button: coordinates are picked directly, names search now
  const search = () => {
    const q = query.trim();
    if (!q) return;
    const m = q.match(COORD);
    if (m) {
      pick({ lat: Number(m[1]), lon: Number(m[2]), label: `${m[1]}, ${m[2]}` });
      return;
    }
    runSearch(q);
  };

  const detect = () => {
    if (!("geolocation" in navigator)) {
      setMsg("Location is not supported by this browser.");
      return;
    }
    setBusy(true);
    setMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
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
      <strong>{label}</strong>
      <div className="ui-muted" style={{ margin: "2px 0 8px" }}>
        {value ? value.label : "Not set"}
      </div>
      <div className="ui-search">
        <div className="ui-search-box">
          <Search size={18} />
          <input
            placeholder="Place name or 25.61, 85.14"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && search()}
          />
          <button type="button" className="ui-btn" onClick={search} disabled={busy}>
            {busy ? "..." : "Search"}
          </button>
        </div>
        <button type="button" className="ui-btn" onClick={detect} disabled={busy}>
          <LocateFixed size={16} /> My location
        </button>
      </div>
      {results.length > 0 && (
        <div className="ui-results">
          {results.map((p, i) => (
            <button type="button" key={`${p.lat}-${p.lon}-${i}`} onClick={() => pick(p)}>
              {p.label || `${p.lat}, ${p.lon}`}
            </button>
          ))}
        </div>
      )}
      {msg && <p className="ui-muted ui-error" style={{ marginTop: 8 }}>{msg}</p>}
    </div>
  );
}