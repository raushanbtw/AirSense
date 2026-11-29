import { useState } from "react";
import { Navigation } from "lucide-react";
import Section from "../components/Section";
import PlacePicker from "../components/PlacePicker";
import RouteMap from "../components/RouteMap";
import { aqiCategory } from "../utils/aqiColors";
import { compareRoutes, mlErrorMessage } from "../services/mlService";

const fmt = (iso) =>
  new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const LEGEND = [
  ["Good", "#00b050"],
  ["Satisfactory", "#92d050"],
  ["Moderate", "#ffd600"],
  ["Poor", "#ff9900"],
  ["Very Poor", "#e53935"],
  ["Severe", "#8b0000"],
];

function RoutesPage() {
  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const [selected, setSelected] = useState(null);
  const [state, setState] = useState({ loading: false, error: null, result: null });

  const setPoint = (setter) => (place) => {
    setter(place);
    setSelected(null);
    setState({ loading: false, error: null, result: null });
  };

  const swap = () => {
    setFrom(to);
    setTo(from);
    setSelected(null);
    setState({ loading: false, error: null, result: null });
  };

  const compare = async () => {
    if (!from || !to) return;
    setSelected(null);
    setState({ loading: true, error: null, result: null });
    try {
      const result = await compareRoutes({ lat: from.lat, lon: from.lon }, { lat: to.lat, lon: to.lon });
      setSelected(result.recommended_route);
      setState({ loading: false, error: null, result });
    } catch (err) {
      setState({ loading: false, error: mlErrorMessage(err), result: null });
    }
  };

  const r = state.result;
  return (
    <main className="dash">
      <Section title="Map & Routes" icon={Navigation}>
        <section className="card tint-grey">
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
            <PlacePicker label="Starting point" value={from} onChange={setPoint(setFrom)} />
            <PlacePicker label="Destination" value={to} onChange={setPoint(setTo)} />
          </div>
          <div style={{ display: "flex", gap: 8, margin: "10px 0" }}>
            <button onClick={compare} disabled={!from || !to || state.loading}>
              {state.loading ? "Comparing routes..." : "Compare routes"}
            </button>
            <button onClick={swap} disabled={!from && !to}>
              Swap
            </button>
          </div>
          {state.error && <p>{state.error}</p>}
          {r && (
            <p>
              <strong>{r.reason}</strong>
            </p>
          )}

          <RouteMap routes={r?.routes || []} selected={selected} source={from} dest={to} />

          <div className="tiny" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 6 }}>
            {LEGEND.map(([name, color]) => (
              <span key={name}>
                <span style={{ display: "inline-block", width: 10, height: 10, background: color, marginRight: 4 }} />
                {name}
              </span>
            ))}
          </div>

          {r &&
            r.routes.map((rt) => (
              <div
                key={rt.route_id}
                onClick={() => setSelected(rt.route_id)}
                style={{
                  borderLeft: `6px solid ${aqiCategory(rt.mean_aqi).color}`,
                  padding: "4px 10px",
                  margin: "6px 0",
                  cursor: "pointer",
                  background: rt.route_id === selected ? "rgba(59,130,246,0.12)" : "transparent",
                }}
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
          {r && (
            <p className="tiny">
              Click a route to highlight it. Colours show estimated AQI along the road, from interpolated station readings as of{" "}
              {fmt(r.air_quality_as_of)}. Both points must be in India.
            </p>
          )}
        </section>
      </Section>
    </main>
  );
}

export default RoutesPage;
