import { useState } from "react";
import { Navigation, ArrowLeftRight } from "lucide-react";
import Section from "../components/Section";
import PlacePicker from "../components/PlacePicker";
import RouteMap from "../components/RouteMap";
import { aqiCategory } from "../utils/aqiColors";
import { compareRoutes, mlErrorMessage } from "../services/mlService";
import "./ui-theme.css";
import useKeptState from "../hooks/useKeptState";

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
  const [from, setFrom] = useKeptState("routes:from", null);
  const [to, setTo] = useKeptState("routes:to", null);
  const [selected, setSelected] = useKeptState("routes:selected", null);
const [kept, setState] = useKeptState("routes:state", {
  loading: false,
  error: null,
  result: null,
});
const state = kept.loading ? { ...kept, loading: false } : kept;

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
        <div className="route-stack">
          <section className="ui-card ui-blue">
            <div className="route-pickers">
              <PlacePicker label="Starting point" value={from} onChange={setPoint(setFrom)} />
              <PlacePicker label="Destination" value={to} onChange={setPoint(setTo)} />
            </div>
            <div className="route-actions">
              <button type="button" className="ui-btn primary" onClick={compare} disabled={!from || !to || state.loading}>
                {state.loading ? "Comparing routes..." : "Compare routes"}
              </button>
              <button type="button" className="ui-btn" onClick={swap} disabled={!from && !to}>
                <ArrowLeftRight size={16} /> Swap
              </button>
            </div>
            {state.error && <p className="ui-error" style={{ marginTop: 10 }}>{state.error}</p>}
            {r && <p style={{ marginTop: 10 }}><strong>{r.reason}</strong></p>}
          </section>

          <section className="ui-card">
            <RouteMap routes={r?.routes || []} selected={selected} source={from} dest={to} />
            <div className="legend">
              {LEGEND.map(([name, color]) => (
                <span key={name}>
                  <i style={{ background: color }} />
                  {name}
                </span>
              ))}
            </div>
          </section>

          {r && (
            <>
              <div className="route-grid">
                {r.routes.map((rt) => {
                  const recommended = rt.route_id === r.recommended_route;
                  const pct = rt.exposure_vs_fastest_pct;
                  const extra = rt.extra_minutes_vs_fastest;
                  return (
                    <div
                      key={rt.route_id}
                      className={`ui-card route-card ${recommended ? "ui-green" : ""} ${rt.route_id === selected ? "selected" : ""}`}
                      style={{ borderLeftColor: aqiCategory(rt.mean_aqi).color }}
                      onClick={() => setSelected(rt.route_id)}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <strong>Route {rt.route_id + 1}</strong>
                        {recommended && <span className="pill" style={{ marginLeft: "auto" }}>Recommended</span>}
                      </div>
                      <div className="route-stats">
                        <span>{rt.duration_min} min</span>
                        <span>{rt.distance_km} km</span>
                      </div>
                      <div className="ui-muted">
                        Average AQI <strong>{rt.mean_aqi}</strong> ({rt.category_of_mean}), peak {rt.max_aqi}
                      </div>
                      <div className="ui-muted">
                        Exposure {pct > 0 ? "+" : ""}{pct}% vs fastest
                        {extra ? `, ${extra > 0 ? "+" : ""}${extra} min` : ""}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="ui-muted">
                Click a route to highlight it. Colours show estimated AQI along the road, from interpolated station
                readings as of {fmt(r.air_quality_as_of)}. Both points must be in India.
              </p>
            </>
          )}
        </div>
      </Section>
    </main>
  );
}

export default RoutesPage;