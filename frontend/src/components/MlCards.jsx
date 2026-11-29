import { useState } from "react";
import { TrendingUp, Navigation } from "lucide-react";
import { aqiCategory } from "../utils/aqiColors";
import { compareRoutes, mlErrorMessage } from "../services/mlService";

const STALE_HOURS = 6;
const fmt = (iso) =>
  new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function statusMessage(forecast, hasLocation) {
  if (!hasLocation) return "Choose a location (detect, search or enter coordinates) to see the forecast.";
  if (forecast.loading) return "Calculating the 24-hour forecast...";
  if (forecast.error) return `Forecast unavailable: ${forecast.error}`;
  return null;
}

function StaleNotice({ issuedAt }) {
  const ageHours = (Date.now() - new Date(issuedAt).getTime()) / 36e5;
  if (!(ageHours > STALE_HOURS)) return null;
  return (
    <p className="tiny" style={{ color: "#b45309" }}>
      Demo data: this forecast is based on stored readings up to {fmt(issuedAt)}, not live data.
    </p>
  );
}

export function ForecastCard({ forecast, hasLocation }) {
  const msg = statusMessage(forecast, hasLocation);
  const d = forecast.data;
  const at = (h) => d?.forecast?.find((x) => x.hours_ahead === h)?.aqi;
  const boxes = [["Now", d?.current_aqi_estimate], ["+3h", at(3)], ["+6h", at(6)], ["+12h", at(12)], ["+24h", at(24)]];

  return (
    <section className="card tint-grey">
      <h2>AQI Forecast</h2>
      {msg && <p>{msg}</p>}
      <div className="fc-grid">
        {boxes.map(([label, v]) => (
          <div key={label} className={`fc-box${v == null ? " muted" : ""}`}>
            <span>{label}</span>
            <strong>{v == null ? "--" : v}</strong>
            <div className="fc-bar" style={{ background: v == null ? "#cbd2d9" : aqiCategory(v).color }} />
          </div>
        ))}
      </div>
      {d && (
        <>
          <p>
            Peak AQI {d.summary.max_aqi} around {fmt(d.summary.max_at)} ({d.summary.health.category}).{" "}
            {d.summary.health.advice}
          </p>
          <StaleNotice issuedAt={d.issued_at} />
          <p className="tiny">
            Confidence: {d.data_quality.confidence} (nearest station {d.data_quality.nearest_station_km} km). LSTM forecast
            of the CPCB-style 24-hour AQI, model {d.model_version}.
          </p>
        </>
      )}
    </section>
  );
}

export function TrendCard({ forecast, hasLocation }) {
  const msg = statusMessage(forecast, hasLocation);
  const pts = forecast.data?.forecast || [];
  const W = 300, H = 120, padX = 12, padTop = 10, base = 104;
  const maxY = Math.max(100, ...pts.map((p) => p.aqi)) * 1.1;
  const x = (i) => padX + (i * (W - 2 * padX)) / Math.max(pts.length - 1, 1);
  const y = (v) => base - (v / maxY) * (base - padTop);

  return (
    <section className="card tint-grey">
      <h2>
        <TrendingUp size={20} /> AQI Trend (next 24 h)
      </h2>
      {msg && <p>{msg}</p>}
      {pts.length > 0 && (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img" aria-label="Hourly AQI forecast">
            <line x1={padX} y1={base} x2={W - padX} y2={base} stroke="#9aa5b1" strokeWidth="0.5" />
            <polyline fill="none" stroke="#3b82f6" strokeWidth="1.5" points={pts.map((p, i) => `${x(i)},${y(p.aqi)}`).join(" ")} />
            {pts.map((p, i) => (
              <circle key={p.time} cx={x(i)} cy={y(p.aqi)} r="2.2" fill={p.color}>
                <title>{`${fmt(p.time)}: AQI ${p.aqi} (${p.category})`}</title>
              </circle>
            ))}
            {[0, 5, 11, 17, 23].filter((i) => pts[i]).map((i) => (
              <text key={i} x={x(i)} y={H - 3} fontSize="7" textAnchor="middle" fill="#7b8794">
                +{pts[i].hours_ahead}h
              </text>
            ))}
          </svg>
          <p className="tiny">
            Range {Math.min(...pts.map((p) => p.aqi))}-{Math.max(...pts.map((p) => p.aqi))} AQI. Hover a point for the time and
            category.
          </p>
        </>
      )}
    </section>
  );
}

export function RouteCard({ source }) {
  const [dest, setDest] = useState({ lat: "", lon: "" });
  const [state, setState] = useState({ loading: false, error: null, result: null });

  const run = async () => {
    const lat = Number(dest.lat), lon = Number(dest.lon);
    if (!source) return setState({ loading: false, error: "Choose your starting location first.", result: null });
    if (dest.lat.trim() === "" || dest.lon.trim() === "" || !Number.isFinite(lat) || !Number.isFinite(lon))
      return setState({ loading: false, error: "Enter the destination latitude and longitude.", result: null });
    setState({ loading: true, error: null, result: null });
    try {
      const result = await compareRoutes({ lat: source.latitude, lon: source.longitude }, { lat, lon });
      setState({ loading: false, error: null, result });
    } catch (err) {
      setState({ loading: false, error: mlErrorMessage(err), result: null });
    }
  };

  const input = { width: 110, padding: "6px 8px", marginRight: 8 };
  const r = state.result;
  return (
    <section className="card tint-grey">
      <h2>
        <Navigation size={20} /> Route pollution
      </h2>
      <p className="tiny">From your selected location to a destination. Compares alternative routes by estimated air-pollution exposure.</p>
      <div style={{ margin: "8px 0" }}>
        <input style={input} placeholder="Dest. latitude" value={dest.lat} onChange={(e) => setDest({ ...dest, lat: e.target.value })} />
        <input style={input} placeholder="Dest. longitude" value={dest.lon} onChange={(e) => setDest({ ...dest, lon: e.target.value })} />
        <button onClick={run} disabled={state.loading}>{state.loading ? "Comparing..." : "Compare routes"}</button>
      </div>
      {state.error && <p>{state.error}</p>}
      {r && (
        <>
          <p><strong>{r.reason}</strong></p>
          {r.routes.map((rt) => (
            <div key={rt.route_id} style={{ borderLeft: `6px solid ${aqiCategory(rt.mean_aqi).color}`, padding: "4px 10px", margin: "6px 0" }}>
              <strong>Route {rt.route_id + 1}{rt.route_id === r.recommended_route ? " - recommended" : ""}</strong>
              <div className="tiny">
                {rt.duration_min} min, {rt.distance_km} km | average AQI {rt.mean_aqi} ({rt.category_of_mean}), peak {rt.max_aqi} |
                exposure {rt.exposure_vs_fastest_pct > 0 ? "+" : ""}{rt.exposure_vs_fastest_pct}% vs fastest
                {rt.extra_minutes_vs_fastest ? `, ${rt.extra_minutes_vs_fastest > 0 ? "+" : ""}${rt.extra_minutes_vs_fastest} min` : ""}
              </div>
            </div>
          ))}
          <p className="tiny">Estimates from interpolated station readings as of {fmt(r.air_quality_as_of)}.</p>
        </>
      )}
    </section>
  );
}
