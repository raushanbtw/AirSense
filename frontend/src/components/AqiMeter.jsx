const MAX = 300;
const pos = (v) => `${(Math.min(Math.max(v, 0), MAX) / MAX) * 100}%`;

export default function AqiMeter({ aqi, alert = 100, color = "#facc15" }) {
  if (!Number.isFinite(aqi)) return null;
  return (
    <div className="aqi-meter">
      <div className="aqi-meter-track">
        <span className="aqi-meter-alert" style={{ left: pos(alert) }} />
        <span className="aqi-meter-dot" style={{ left: pos(aqi), background: color }} />
      </div>
      <div className="aqi-meter-labels">
        <span>0</span>
        <span className="aqi-meter-alert-label" style={{ left: pos(alert) }}>Alert: {alert}</span>
        <span>300+</span>
      </div>
    </div>
  );
}