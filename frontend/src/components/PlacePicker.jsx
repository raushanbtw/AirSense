import { useState } from "react";
import { searchPlaces } from "../services/mlService";

const COORD = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/;

export default function PlacePicker({ label, value, onChange }) {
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
    if (m) {
      pick({ lat: Number(m[1]), lon: Number(m[2]), label: `${m[1]}, ${m[2]}` });
      return;
    }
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

  const useMine = () => {
    if (!("geolocation" in navigator)) {
      setMsg("Location is not supported by this browser.");
      return;
    }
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
    <div style={{ flex: "1 1 280px", minWidth: 260 }}>
      <strong>{label}</strong>
      <div className="tiny" style={{ margin: "2px 0 6px" }}>
        {value ? value.label : "Not set"}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <input
          style={{ flex: 1, minWidth: 140, padding: "6px 8px" }}
          placeholder="Place name or 25.61, 85.14"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
        />
        <button onClick={search} disabled={busy}>
          {busy ? "..." : "Search"}
        </button>
        <button onClick={useMine} disabled={busy}>
          My location
        </button>
      </div>
      {results.map((p, i) => (
        <button
          key={`${p.lat}-${p.lon}-${i}`}
          style={{ display: "block", width: "100%", textAlign: "left", margin: "3px 0" }}
          onClick={() => pick(p)}
        >
          {p.label || `${p.lat}, ${p.lon}`}
        </button>
      ))}
      {msg && <div className="tiny">{msg}</div>}
    </div>
  );
}
