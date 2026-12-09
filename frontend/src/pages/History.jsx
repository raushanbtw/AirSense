import useLocation from "../hooks/useLocation";
import useAqiTimeline from "../hooks/useAqiTimeline";
import AqiTimelineChart from "../components/AqiTimelineChart";
import { aqiCategory } from "../utils/aqiColors";

export default function History() {
  const { coords, error: locError, loading: locLoading, request } = useLocation();
  const { rows, nowT, errors, loading, reload } = useAqiTimeline(coords);

  const past = rows.filter((r) => r.past != null && r.t <= nowT);
  const future = rows.filter((r) => r.forecast != null && r.t > nowT);
  const current = past.at(-1)?.past;
  const peak = future.length ? future.reduce((a, b) => (b.forecast > a.forecast ? b : a)) : null;
  const best = future.length ? future.reduce((a, b) => (b.forecast < a.forecast ? b : a)) : null;
  const hhmm = (t) => new Date(t).toLocaleTimeString("en-IN",
    { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

  return (
    <div style={{ padding: 16 }}>
      <h2>AQI History &amp; Forecast</h2>
      <p style={{ opacity: 0.7 }}>Past 24 hours (observed) and next 24 hours (predicted)</p>

      {!coords && (
        <button onClick={request} disabled={locLoading}>
          {locLoading ? "Locating…" : "Use my location"}
        </button>
      )}
      {locError && <p style={{ color: "#c0392b" }}>{locError}</p>}
      {loading && <p>Loading chart…</p>}
      {errors.map((e) => <p key={e} style={{ color: "#c0392b" }}>{e}</p>)}

      {rows.length > 0 && (
        <>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", margin: "12px 0" }}>
            {current != null && <Stat label="Latest observed" value={current} />}
            {peak && <Stat label={`Forecast peak at ${hhmm(peak.t)}`} value={peak.forecast} />}
            {best && <Stat label={`Best time ${hhmm(best.t)}`} value={best.forecast} />}
          </div>
          <AqiTimelineChart rows={rows} nowT={nowT} />
          <div style={{ display: "flex", gap: 16, fontSize: 13, marginTop: 8 }}>
            <span>━ Observed</span><span>┅ Forecast</span>
            <button onClick={reload} style={{ marginLeft: "auto" }}>Refresh</button>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }) {
  const cat = aqiCategory(value);
  return (
    <div style={{ border: "1px solid #8884", borderRadius: 10, padding: "8px 14px" }}>
      <div style={{ fontSize: 12, opacity: 0.7 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: cat.color }}>
        {value} <span style={{ fontSize: 12, fontWeight: 400 }}>{cat.label}</span>
      </div>
    </div>
  );
}