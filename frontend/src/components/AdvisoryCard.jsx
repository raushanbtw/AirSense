import { ShieldCheck, ShieldAlert, Home, Dumbbell, Wind, Sun, ArrowRight } from "lucide-react";
import { aqiCategory } from "../utils/aqiColors";
import { getCurrentAir } from "../utils/currentAir";  

const BANDS = [
  {
    max: 100, tone: "#16a34a", Icon: ShieldCheck, headline: "Air is fine for most people",
    tips: [[Sun, "Enjoy the outdoors"], [Wind, "Open windows"]]
  },
  {
    max: 200, tone: "#d97706", Icon: ShieldAlert, headline: "Sensitive people, take care",
    tips: [[Home, "Limit time outdoors"], [Dumbbell, "No hard exercise outside"]]
  },
  {
    max: Infinity, tone: "#dc2626", Icon: ShieldAlert, headline: "Unhealthy for everyone",
    tips: [[Home, "Stay indoors"], [Wind, "Wear an N95 mask outside"]]
  },
];

// Opens the Map & Routes page by pressing its menu item
function openRoutes() {
  const btn = [...document.querySelectorAll(".nav-btn, .bn-item")].find((b) =>
    /map\s*&\s*routes/i.test(b.textContent)
  );
  btn?.click();
}

export default function AdvisoryCard({ user, data, loading, hasLocation }) {
  const aqi = Number(data?.aqi);
  const threshold = user?.alertPreferences?.aqiThreshold ?? 100;
  const profile = user?.healthProfile || {};
  const flags = [profile.asthma && "Asthma", profile.elderly && "Elderly", profile.children && "Children"].filter(Boolean);

  if (!hasLocation || loading || !Number.isFinite(aqi)) {
    return (
      <section className="card advisory tint-blue">
        <div className="card-head">
          <div className="icon-bubble"><ShieldCheck size={22} /></div>
          <div className="grow"><strong>Health Advisory</strong></div>
        </div>
        <p className="tiny">
          {!hasLocation ? "Choose a location to see your advice." : loading ? "Checking air quality..." : "No air quality reading yet."}
        </p>
      </section>
    );
  }

  const band = BANDS.find((b) => aqi <= b.max);
  const cat = aqiCategory(Math.round(aqi));

  return (
    <section className="card advisory tint-blue">
      <div className="card-head">
        <div
          className="icon-bubble"
          style={{ background: `color-mix(in srgb, ${cat.color} 18%, transparent)`, color: cat.color }}
        >
          <band.Icon size={22} />
        </div>
        <div className="grow">
          <strong>Health Advisory</strong>
          <span className="mono">Alert threshold: {threshold} AQI</span>
        </div>
        <span className="pill tone" style={{ "--tone": cat.color }}>
          <i className="dot" style={{ background: cat.color }} />AQI {Math.round(aqi)}
        </span>
      </div>

      <p className="adv-headline" style={{ "--tone": band.tone }}>{band.headline}</p>
      <div className="adv-chips">
        {band.tips.map(([Icon, text]) => (
          <span key={text}><Icon size={14} />{text}</span>
        ))}
      </div>

      <div className="adv-foot">
        <span>
          {flags.length > 0 && aqi > 100 ? <>Extra care: <span className="warn">{flags.join(", ")}</span></> : ""}
        </span>
        <button type="button" className="view-link" onClick={openRoutes}>
          View cleaner routes <ArrowRight size={14} />
        </button>
      </div>
    </section>
  );
}