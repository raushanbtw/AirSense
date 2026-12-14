import { Gauge, MapPin, Thermometer, Droplets, Wind } from "lucide-react";
import { getCurrentAir } from "../utils/currentAir";  

function nearestMonitor(data) {
  const candidates = [];

  const waqi = getCurrentAir(data);
  if (waqi?.station?.name && typeof waqi.station.distanceKm === "number") {
    candidates.push({ name: waqi.station.name, km: waqi.station.distanceKm });
  }

  const openaq = data?.airQuality?.openaq?.pollutants;
  if (openaq) {
    for (const p of Object.values(openaq)) {
      if (typeof p.distanceKm === "number") {
        candidates.push({ name: p.station, km: p.distanceKm });
      }
    }
  }

  if (candidates.length === 0) return null;
  return candidates.sort((a, b) => a.km - b.km)[0];
}

function show(value, unit) {
  return typeof value === "number" ? `${value} ${unit}` : "n/a";
}

function Stat({ icon: Icon, tint, title, badge, children }) {
  return (
    <div className={`card stat ${tint}`}>
      <div className="icon-bubble">
        <Icon size={22} />
      </div>
      <div className="stat-body">
        <div className="stat-top">
          <span className="stat-title">{title}</span>
          {badge}
        </div>
        <strong className="stat-value">{children}</strong>
      </div>
    </div>
  );
}

function StatsRow({ data, forecast }) {
  const weather = data?.weather;
  const monitor = nearestMonitor(data);
  const fc = forecast?.data;
  const err = fc?.expected_error;

  let accuracy = "Choose a location";
  let accuracyNote = "Shown once a forecast exists";
  if (forecast?.loading) {
    accuracy = "Calculating...";
    accuracyNote = null;
  } else if (fc) {
    accuracy = typeof err?.mae === "number" ? `±${Math.round(err.mae)} AQI` : "n/a";
    accuracyNote = `typical error · confidence ${fc.data_quality.confidence}`;
  } else if (forecast?.error) {
    accuracy = "n/a";
    accuracyNote = "Forecast unavailable";
  }

  return (
    <section className="stats">
      <Stat icon={Gauge} tint="tint-grey" title="Forecast Accuracy">
        {accuracy}
        {accuracyNote && (
          <small className="tiny block" title={err?.basis || ""}>
            {accuracyNote}
          </small>
        )}
      </Stat>

      <Stat icon={MapPin} tint="tint-blue" title="Nearest Monitor">
        {monitor ? `${monitor.name}` : "n/a"}
        {monitor && <small className="tiny block">{monitor.km} km away</small>}
      </Stat>

      <Stat
        icon={Thermometer}
        tint="tint-red"
        title="Temperature"
      >
        {show(weather?.temperature, "°C")}
      </Stat>

      <Stat
        icon={Droplets}
        tint="tint-teal"
        title="Humidity"
      
      >
        {show(weather?.humidity, "%")}
      </Stat>

      <Stat
        icon={Wind}
        tint="tint-purple"
        title="Wind Speed"
      >
        {show(weather?.windSpeed, "m/s")}
      </Stat>
    </section>
  );
}

export default StatsRow;