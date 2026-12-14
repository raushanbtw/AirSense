const { getOpenAqAirQuality } = require("./openaqService");
const { getWaqiAirQuality } = require("./waqiService");
const { getWeather } = require("./weatherService");
const { getTraffic } = require("./trafficService");
const { toUtcIso } = require("../utils/clean");

// CPCB (India) AQI breakpoints: [concLow, concHigh, aqiLow, aqiHigh]
const PM25 = [[0,30,0,50],[30,60,50,100],[60,90,100,200],[90,120,200,300],[120,250,300,400],[250,1e9,400,500]];
const PM10 = [[0,50,0,50],[50,100,50,100],[100,250,100,200],[250,350,200,300],[350,430,300,400],[430,1e9,400,500]];

function subIndex(conc, breakpoints) {
  if (typeof conc !== "number") return null;
  for (const [cl, ch, il, ih] of breakpoints) {
    if (conc <= ch) return Math.round(il + ((conc - cl) * (ih - il)) / (ch - cl));
  }
  return 500;
}

// OpenAQ has no overall AQI, so compute it from PM2.5 / PM10
function openaqAqi(openaq) {
  if (!openaq) return null;
  const vals = [
    subIndex(openaq.pollutants.pm25?.value, PM25),
    subIndex(openaq.pollutants.pm10?.value, PM10),
  ].filter((v) => v !== null);
  return vals.length ? Math.max(...vals) : null;
}

// Station info from the first OpenAQ pollutant (all share the nearest station)
function openaqStation(openaq) {
  const first = openaq ? Object.values(openaq.pollutants)[0] : null;
  if (!first) return null;
  return {
    name: first.station,
    distanceKm: first.distanceKm,
    latitude: first.stationLatitude,
    longitude: first.stationLongitude,
  };
}

async function getEnvironment(lat, lon) {
  const names = ["openaq", "waqi", "weather", "traffic"];

  const results = await Promise.allSettled([
    getOpenAqAirQuality(lat, lon),
    getWaqiAirQuality(lat, lon),
    getWeather(lat, lon),
    getTraffic(lat, lon),
  ]);

  const [openaq, waqi, weather, traffic] = results.map((r) =>
    r.status === "fulfilled" ? r.value : null
  );

  const errors = results
    .map((r, i) =>
      r.status === "rejected" ? { source: names[i], message: r.reason.message } : null
    )
    .filter(Boolean);

  errors.forEach((e) => console.error(`${e.source} error:`, e.message));

  // Make every timestamp UTC
  if (openaq) {
    for (const p of Object.values(openaq.pollutants)) {
      p.timestamp = toUtcIso(p.timestamp);
    }
  }
  if (waqi) waqi.timestamp = toUtcIso(waqi.timestamp);
  if (weather) weather.timestamp = toUtcIso(weather.timestamp);
  if (traffic) traffic.timestamp = toUtcIso(traffic.timestamp);

  // One place decides which source the UI shows:
  // WAQI if it is nearby (<= 50 km, enforced in waqiService), else OpenAQ.
  const primary = waqi ? "waqi" : openaq ? "openaq" : null;
  const station = waqi ? waqi.station : openaqStation(openaq);
  const aqi = waqi?.aqi ?? openaqAqi(openaq);

  return {
    location: { latitude: lat, longitude: lon },
    collectedAt: new Date().toISOString(),
    airQuality: { openaq, waqi },
    primary,
    station,
    aqi,
    weather,
    traffic,
    unavailable: errors.map((e) => e.source),
    errors,
  };
}

module.exports = { getEnvironment };