import { Cloud, Flame, FlaskConical, Waves, Grip } from "lucide-react";
import LevelBadge from "./LevelBadge";
import { getCurrentAir } from "../utils/currentAir";  

const ITEMS = [
  { key: "o3", name: "O₃", note: "Ground-level ozone that can irritate the lungs", icon: Cloud, tint: "tint-blue", color: "#3b82f6" },
  { key: "co", name: "CO", note: "A harmful gas from incomplete combustion", icon: Flame, tint: "tint-green", color: "#22c55e" },
  { key: "no2", name: "NO₂", note: "A gas from vehicles and industrial emissions", icon: FlaskConical, tint: "tint-purple", color: "#8b5cf6" },
  { key: "pm25", name: "PM2.5", note: "Very small particles that can enter deep into the lungs", icon: Waves, tint: "tint-pink", color: "#f43f5e" },
  { key: "pm10", name: "PM10", note: "Larger particles that can affect breathing", icon: Grip, tint: "tint-yellow", color: "#f59e0b" },
];

function pick(data, key) {
  const raw = data?.airQuality?.openaq?.pollutants?.[key];
  const value = Number(raw?.value);
  if (raw && raw.value != null && Number.isFinite(value)) {
    return {
      value,
      unit: raw.unit,
      source: `${raw.station} (${raw.distanceKm} km)`,
    };
  }

  const rawIndex = getCurrentAir(data)?.pollutants?.[key];
  const index = Number(rawIndex);
  if (rawIndex != null && Number.isFinite(index)) {
    return { value: index, unit: "AQI sub-index", source: "WAQI" };
  }

  return null;
}

function PollutantCards({ data }) {
  return (
    <div className="pollutant-grid">
      {ITEMS.map((item) => {
        const reading = pick(data, item.key);
        const Icon = item.icon;

        return (
          <div key={item.key} className={`card pollutant ${item.tint}`}>
            <div className="pollutant-head">
              <Icon size={28} className="pollutant-icon" />
              <strong className="pollutant-name">{item.name}</strong>
              {reading && <LevelBadge kind={item.key} value={reading.value} unit={reading.unit} />}
            </div>

            <p className="small pollutant-desc">{item.note}</p>

            <div className="pollutant-value">
              {reading ? (
                <>
                  <span className="pollutant-number">{reading.value}</span>
                  <small>{reading.unit}</small>
                </>
              ) : (
                <small>No data</small>
              )}
            </div>

            {reading && <p className="tiny">{reading.source}</p>}
          </div>
        );
      })}
    </div>
  );
}

export default PollutantCards;