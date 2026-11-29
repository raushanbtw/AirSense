import { useState } from "react";
import { Navigation, Search } from "lucide-react";
import { aqiCategory } from "../utils/aqiColors";
import { compareRoutes, searchPlaces, mlErrorMessage } from "../services/mlService";

const fmt = (iso) =>
  new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function RouteCard({ source }) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState([]);
  const [dest, setDest] = useState(null);
  const [state, setState] = useState({ loading: false, error: null, result: null });

  const search = async () => {
    if (!query.trim()) return;
    setDest(null);
    setPlaces([]);
    setState({ loading: true, error: null, result: null });
    try {
      const found = await searchPlaces(query.trim());
      setPlaces(found.slice(0, 5));
      setState({ loading: false, error: found.length ? null : "No places found. Try another name.", result: null });
    } catch {
      setState({ loading: false, error: "Place search failed.", result: null });
    }
  };

  const choose = async (place) => {
    setDest(place);
    setPlaces([]);
    if (!source) {
      setState({ loading: false, error: "Choose your starting location first.", result: null });
      return;
    }
    setState({ loading: true, error: null, result: null });
    try {
      const result = await compareRoutes(
        { lat: source.latitude, lon: source.longitude },
        { lat: place.lat, lon: place.lon }
      );
      setState({ loading: false, error: null, result });
    } catch (err) {
      setState({ loading: false, error: mlErrorMessage(err), result: null });
    }
  };

  const r = state.result;
  return (
    <section className="card tint-grey">
      <h2>
        <Navigation size={20} /> Route pollution
      </h2>
      <p className="tiny">
        From: {source ? source.label || "your selected location" : "choose a location above"}
        {dest ? ` → To: ${dest.label}` : ""}
      </p>
      <div style={{ margin: "8px 0", display: "flex", gap: 8 }}>
        <input
          style={{ flex: 1, padding: "6px 8px" }}
          placeholder="Search destination, e.g. Gaya"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
        />
        <button onClick={search} disabled={state.loading}>
          <Search size={14} /> {state.loading ? "Working..." : "Search"}
        </button>
      </div>
      {places.map((p, i) => (
        <div key={`${p.lat}-${p.lon}-${i}`}>
          <button style={{ width: "100%", textAlign: "left", margin: "2px 0" }} onClick={() => choose(p)}>
            {p.label || `${p.lat}, ${p.lon}`}
          </button>
        </div>
      ))}
      {state.error && <p>{state.error}</p>}
      {r && (
        <>
          <p>
            <strong>{r.reason}</strong>
          </p>
          {r.routes.map((rt) => (
            <div
              key={rt.route_id}
              style={{ borderLeft: `6px solid ${aqiCategory(rt.mean_aqi).color}`, padding: "4px 10px", margin: "6px 0" }}
            >
              <strong>
                Route {rt.route_id + 1}
                {rt.route_id === r.recommended_route ? " - recommended" : ""}
              </strong>
              <div className="tiny">
                {rt.duration_min} min, {rt.distance_km} km | average AQI {rt.mean_aqi} ({rt.category_of_mean}), peak {rt.max_aqi} |
                exposure {rt.exposure_vs_fastest_pct > 0 ? "+" : ""}
                {rt.exposure_vs_fastest_pct}% vs fastest
                {rt.extra_minutes_vs_fastest
                  ? `, ${rt.extra_minutes_vs_fastest > 0 ? "+" : ""}${rt.extra_minutes_vs_fastest} min`
                  : ""}
              </div>
            </div>
          ))}
          <p className="tiny">Estimates from interpolated station readings as of {fmt(r.air_quality_as_of)}.</p>
        </>
      )}
    </section>
  );
}
