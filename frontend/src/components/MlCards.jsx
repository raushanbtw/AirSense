import { useState } from "react";
import { TrendingUp, Navigation } from "lucide-react";
import { aqiCategory } from "../utils/aqiColors";
import { compareRoutes, mlErrorMessage } from "../services/mlService";

const STALE_HOURS = 6;
const FADE_HOURS = 6; // how long the correction to the real AQI fades out
const fmt = (iso) =>
  new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

// Model forecast, pulled toward the real current AQI; the pull fades out over FADE_HOURS
function anchored(d, currentAqi) {
  const raw = d?.forecast ?? [];
  if (!raw.length || !Number.isFinite(currentAqi)) return raw;
  const offset = currentAqi - raw[0].aqi;
  return raw.map((p, i) => {
    const w = Math.max(0, 1 - i / FADE_HOURS);
    const aqi = Math.max(0, Math.round(p.aqi + offset * w));
    const c = aqiCategory(aqi);
    return { ...p, aqi, color: c.color, category: c.label };
  });
}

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

export function ForecastCard({ forecast, hasLocation, currentAqi }) {
  const msg = statusMessage(forecast, hasLocation);
  const d = forecast.data;
  const pts = anchored(d, currentAqi);
  const at = (h) => pts.find((x) => x.hours_ahead === h)?.aqi;
  const now = Number.isFinite(currentAqi) ? Math.round(currentAqi) : d?.current_aqi_estimate;
  const boxes = [["Now", now], ["+3h", at(3)], ["+6h", at(6)], ["+12h", at(12)], ["+24h", at(24)]];
  const peak = pts.length ? pts.reduce((a, b) => (b.aqi > a.aqi ? b : a)) : null;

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
      {d && peak && (
        <>
          <p>
            Peak AQI {peak.aqi} around {fmt(peak.time)} ({aqiCategory(peak.aqi).label}). {d.summary.health.advice}
          </p>
          <StaleNotice issuedAt={d.issued_at} />
          <p className="tiny">
            Confidence: {d.data_quality.confidence} (nearest station {d.data_quality.nearest_station_km} km). LSTM forecast
            of the CPCB-style 24-hour AQI, model {d.model_version}. "Now" is the live reading; the next hours are
            adjusted toward it.
          </p>
        </>
      )}
    </section>
  );
}

function smoothPath(xy) {
  return xy.reduce((d, [px, py], i) => {
    if (i === 0) return `M${px},${py}`;
    const [qx, qy] = xy[i - 1];
    const mx = (qx + px) / 2;
    return `${d} C${mx},${qy} ${mx},${py} ${px},${py}`;
  }, "");
}

export function TrendCard({ forecast, hasLocation, currentAqi }) {
  const [hover, setHover] = useState(null);
  const msg = statusMessage(forecast, hasLocation);
  let pts = anchored(forecast.data, currentAqi);
  if (pts.length && Number.isFinite(currentAqi)) {
    const c = aqiCategory(Math.round(currentAqi));
    pts = [
      { time: new Date().toISOString(), hours_ahead: 0, aqi: Math.round(currentAqi), color: c.color, category: c.label },
      ...pts,
    ];
  }

  const W = 300, H = 140, padX = 4, top = 22, base = 118;
  const n = pts.length;
  const maxY = Math.max(100, ...pts.map((p) => p.aqi)) * 1.15;
  const x = (i) => padX + (i * (W - 2 * padX)) / Math.max(n - 1, 1);
  const y = (v) => base - (v / maxY) * (base - top);
  const xy = pts.map((p, i) => [x(i), y(p.aqi)]);
  const line = n > 1 ? smoothPath(xy) : "";
  const area = n > 1 ? `${line} L${x(n - 1)},${base} L${x(0)},${base} Z` : "";
  const labelIdx = [0, 6, 12, 18, 24].filter((i) => i < n);
  const h = hover != null ? pts[hover] : null;

  return (
    <section className="card tint-grey">
      <h2>
        <TrendingUp size={20} /> AQI Trend (next 24 h)
      </h2>
      {msg && <p>{msg}</p>}
      {n > 1 && (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }} role="img"
               aria-label="Hourly AQI forecast" onMouseLeave={() => setHover(null)}>
            <defs>
              {/* colour along the x-axis follows the AQI of each hour */}
              <linearGradient id="trendColor" gradientUnits="userSpaceOnUse" x1={x(0)} y1="0" x2={x(n - 1)} y2="0">
                {pts.map((p, i) => (
                  <stop key={i} offset={`${(i / (n - 1)) * 100}%`} stopColor={p.color} />
                ))}
              </linearGradient>
              {/* fade from solid at the top to transparent at the bottom */}
              <linearGradient id="trendFade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fff" stopOpacity="0.75" />
                <stop offset="100%" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
              <mask id="trendMask" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
                <rect x="0" y="0" width={W} height={H} fill="url(#trendFade)" />
              </mask>
            </defs>

            {/* vertical grid lines */}
            {labelIdx.map((i) => (
              <line key={i} x1={x(i)} y1={top - 8} x2={x(i)} y2={base} stroke="#9aa5b1" strokeOpacity="0.35" strokeWidth="0.6" />
            ))}

            <path d={area} fill="url(#trendColor)" mask="url(#trendMask)" />
            <path d={line} fill="none" stroke="url(#trendColor)" strokeWidth="2.4" strokeLinecap="round" />

            {labelIdx.map((i) => (
              <text key={i} x={x(i)} y={H - 4} fontSize="7" textAnchor="middle" fill="#7b8794">
                {pts[i].hours_ahead === 0 ? "Now" : `+${pts[i].hours_ahead}h`}
              </text>
            ))}

            {/* hover: one invisible column per hour */}
            {pts.map((p, i) => (
              <rect key={p.time + i} x={x(i) - (W - 2 * padX) / (n - 1) / 2} y="0"
                    width={(W - 2 * padX) / (n - 1)} height={base} fill="transparent"
                    onMouseEnter={() => setHover(i)} />
            ))}
            {h && (
              <g pointerEvents="none">
                <line x1={x(hover)} y1={top - 8} x2={x(hover)} y2={base} stroke={h.color} strokeWidth="0.8" />
                <circle cx={x(hover)} cy={y(h.aqi)} r="3.5" fill={h.color} stroke="#fff" strokeWidth="1.2" />
                <text x={Math.min(Math.max(x(hover), 60), W - 60)} y="10" fontSize="8" fontWeight="600"
                      textAnchor="middle" fill={h.color}>
                  {`${h.hours_ahead === 0 ? "Now" : `+${h.hours_ahead}h`}: AQI ${h.aqi} (${h.category})`}
                </text>
              </g>
            )}
          </svg>
          <p className="tiny">
            Range {Math.min(...pts.map((p) => p.aqi))}-{Math.max(...pts.map((p) => p.aqi))} AQI. Colour follows the AQI
            category at each hour; hover for details.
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
