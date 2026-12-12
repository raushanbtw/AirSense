import { useMemo, useState } from "react";
import { History as HistoryIcon, MapPin, LineChart } from "lucide-react";
import useAqiTimeline from "../hooks/useAqiTimeline";
import AqiTimelineChart from "../components/AqiTimelineChart";
import HistorySearch from "../components/HistorySearch";
import Section from "../components/Section";
import { aqiCategory } from "../utils/aqiColors";
import { loadLocation } from "../utils/sharedLocation";
import "./ui-theme.css";
import useKeptState from "../hooks/useKeptState";

export default function History() {
  const [place, setPlace] = useKeptState("history:place", () => {
    const l = loadLocation();
    return l ? { lat: l.lat, lon: l.lon, label: "My current location" } : null;
  });

  const coords = useMemo(
    () => (place ? { latitude: place.lat, longitude: place.lon } : null),
    [place?.lat, place?.lon]
  );
  const { rows, nowT, errors, loading, reload } = useAqiTimeline(coords);

  const past = rows.filter((r) => r.past != null && r.t <= nowT);
  const future = rows.filter((r) => r.forecast != null && r.t > nowT);
  const current = past.at(-1)?.past;
  const peak = future.length ? future.reduce((a, b) => (b.forecast > a.forecast ? b : a)) : null;
  const best = future.length ? future.reduce((a, b) => (b.forecast < a.forecast ? b : a)) : null;
  const hhmm = (t) =>
    new Date(t).toLocaleTimeString("en-IN", {
      hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata",
    });

  return (
    <main className="dash">
      <section className="ui-card ui-blue">
        <h2 style={{ marginTop: 0 }}>AQI History &amp; Forecast</h2>
        <p className="ui-muted">Past 24 hours (observed) and next 24 hours (predicted)</p>
        {place && (
          <p style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
            <MapPin size={18} /> {place.label}
            <span className="ui-muted" style={{ fontWeight: 400 }}>
              Lat {place.lat.toFixed(4)} | Lon {place.lon.toFixed(4)}
            </span>
          </p>
        )}
        <HistorySearch onChange={setPlace} />
      </section>

      {loading && <p className="ui-muted">Loading chart…</p>}
      {errors.map((e) => <p key={e} className="ui-error">{e}</p>)}

      {rows.length > 0 && (
        <>
          <Section title="Highlights" icon={HistoryIcon}>
            <div className="ui-row">
              {current != null && <Stat tint="ui-blue" label="Latest observed" value={current} />}
              {peak && <Stat tint="ui-red" label={`Forecast peak at ${hhmm(peak.t)}`} value={peak.forecast} />}
              {best && <Stat tint="ui-green" label={`Best time ${hhmm(best.t)}`} value={best.forecast} />}
            </div>
          </Section>

          <Section title="Past 24 h & Next 24 h" icon={LineChart}>
            <div className="ui-card">
              <AqiTimelineChart rows={rows} nowT={nowT} />
              <div style={{ display: "flex", gap: 16, fontSize: 13, marginTop: 8, alignItems: "center" }}>
                <span>━ Observed</span><span>┅ Forecast</span>
                <button className="ui-btn" style={{ marginLeft: "auto", height: 36 }} onClick={reload}>
                  Refresh
                </button>
              </div>
            </div>
          </Section>
        </>
      )}
    </main>
  );
}

function Stat({ label, value, tint }) {
  const cat = aqiCategory(value);
  return (
    <div className={`ui-card ${tint}`}>
      <div className="ui-label">{label}</div>
      <div className="ui-value" style={{ color: cat.color }}>
        {value} <span style={{ fontSize: 13, fontWeight: 400 }}>{cat.label}</span>
      </div>
    </div>
  );
}