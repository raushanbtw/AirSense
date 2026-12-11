import { Car } from "lucide-react";

function levelOf(ratio) {
  if (ratio >= 0.8) return { key: "low", label: "LOW", color: "#16a34a", tint: "tint-green" };
  if (ratio >= 0.5) return { key: "moderate", label: "MODERATE", color: "#eab308", tint: "tint-yellow" };
  return { key: "high", label: "HIGH", color: "#dc2626", tint: "tint-red" };
}

export default function TrafficCard({ traffic, hasLocation, loading }) {
  const cur = traffic?.currentSpeed;
  const free = traffic?.freeFlowSpeed;
  const ok = Number.isFinite(cur) && Number.isFinite(free) && free > 0;
  const ratio = ok ? Math.min(cur / free, 1) : 0;
  const lv = levelOf(ratio);

  return (
    <section className={`card traffic ${ok ? lv.tint : "tint-grey"}`}>
      
      <div className="card-head">
        <div
          className="icon-bubble"
          style={{ background: `color-mix(in srgb, ${ok ? lv.color : "#8a93a0"} 18%, transparent)`, color: ok ? lv.color : "#8a93a0" }}
        >
          <Car size={22} />
        </div>
        <div className="grow">
          <strong>Traffic Corridor</strong>
          <span className="tiny">Live corridor flow</span>
        </div>
        {ok && <span className={`pill level-${lv.key}`}>Congestion: {lv.label}</span>}
        {traffic?.roadClosure && <span className="pill level-high">Road closed</span>}
      </div>

      {!hasLocation && <p className="tiny">Choose a location to see live traffic.</p>}
      {hasLocation && loading && <p className="tiny">Loading traffic...</p>}
      {hasLocation && !loading && !ok && <p className="tiny">Traffic data is not available here.</p>}

      {ok && (
        <>
          <div className="tc-grid">
            <div className="tc-box"><span>Current speed</span><strong>{Math.round(cur)} km/h</strong></div>
            <div className="tc-box"><span>Normal speed</span><strong>{Math.round(free)} km/h</strong></div>
          </div>
          <div className="bar"><span style={{ width: `${ratio * 100}%`, background: lv.color }} /></div>
          <p className="tiny">Moving at {Math.round(ratio * 100)}% of normal speed.</p>
        </>
      )}
    </section>
  );
}