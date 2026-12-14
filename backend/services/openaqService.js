const axios = require("axios");

const BASE = "https://api.openaq.org/v3";
const WANTED = ["pm25", "pm10", "no2", "o3", "co", "so2"];
const MAX_AGE_HOURS = 24;
const MAX_STATIONS = 3;

function headers() {
  return { "X-API-Key": process.env.OPENAQ_API_KEY };
}

function distanceKm(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function getNearbyLocations(lat, lon) {
  const { data } = await axios.get(`${BASE}/locations`, {
    headers: headers(),
    timeout: 8000,
    params: { coordinates: `${lat},${lon}`, radius: 25000, limit: 10 },
  });
  return data.results || [];
}

async function getLatest(locationId) {
  const { data } = await axios.get(`${BASE}/locations/${locationId}/latest`, {
    headers: headers(),
    timeout: 8000,
  });
  return data.results || [];
}

// nearest stations first
async function getNearestStations(lat, lon, limit = MAX_STATIONS) {
  const locations = await getNearbyLocations(lat, lon);
  if (locations.length === 0) {
    throw new Error("OpenAQ has no stations within 25 km");
  }
  return locations
    .map((l) => ({
      ...l,
      distanceKm: l.coordinates
        ? distanceKm(lat, lon, l.coordinates.latitude, l.coordinates.longitude)
        : Infinity,
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}

async function getOpenAqAirQuality(lat, lon) {
  const stations = await getNearestStations(lat, lon);

  const latestResults = await Promise.allSettled(
    stations.map((s) => getLatest(s.id))
  );

  const pollutants = {};
  const now = Date.now();

  stations.forEach((station, i) => {
    if (latestResults[i].status !== "fulfilled") return;

    const sensorMap = {};
    (station.sensors || []).forEach((s) => {
      sensorMap[s.id] = { name: s.parameter?.name, unit: s.parameter?.units };
    });

    for (const r of latestResults[i].value) {
      const sensor = sensorMap[r.sensorsId];
      if (!sensor || !WANTED.includes(sensor.name)) continue;
      if (!String(sensor.unit).includes("g/m")) continue;
      if (typeof r.value !== "number" || r.value < 0) continue;

      const time = r.datetime?.utc;
      const ageHours = (now - new Date(time).getTime()) / 3600000;
      if (!time || Number.isNaN(ageHours) || ageHours > MAX_AGE_HOURS) continue;

      const current = pollutants[sensor.name];
      if (current) {
        const sameStation = current.stationId === station.id;
        if (!sameStation || new Date(current.timestamp) >= new Date(time)) continue;
      }

      pollutants[sensor.name] = {
        value: r.value,
        unit: "µg/m³",
        timestamp: time,
        station: station.name,
        stationId: station.id,
        distanceKm: Math.round(station.distanceKm * 10) / 10,
        stationLatitude: station.coordinates?.latitude ?? null,
        stationLongitude: station.coordinates?.longitude ?? null,
      };
    }
  });

  return {
    source: "openaq",
    pollutants,
    stationsChecked: stations.map((s) => s.name),
  };
}

/* ---------- PAST 24 h AQI ---------- */

// CPCB (India) PM2.5 breakpoints: [concLow, concHigh, aqiLow, aqiHigh]
const BP = [
  [0, 30, 0, 50],
  [30, 60, 50, 100],
  [60, 90, 100, 200],
  [90, 120, 200, 300],
  [120, 250, 300, 400],
  [250, 380, 400, 500],
];

function pm25ToAqi(c) {
  const v = Math.min(Math.max(c, 0), 380);
  const [cl, ch, al, ah] = BP.find(([, hi]) => v <= hi) || BP[BP.length - 1];
  return Math.round(((ah - al) / (ch - cl)) * (v - cl) + al);
}

async function getPastAqi(lat, lon, hours = 24) {
  const stations = await getNearestStations(lat, lon, 5);
  const from = new Date(Date.now() - hours * 3600000).toISOString();

  // try nearest station first, fall back to the next one if it has no data
  for (const station of stations) {
    const sensor = (station.sensors || []).find(
      (s) => s.parameter?.name === "pm25"
    );
    if (!sensor) continue;

    try {
      const { data } = await axios.get(`${BASE}/sensors/${sensor.id}/hours`, {
        headers: headers(),
        timeout: 10000,
        params: { datetime_from: from, limit: 100 },
      });

      const points = (data.results || [])
        .filter((r) => typeof r.value === "number" && r.value >= 0)
        .map((r) => ({
          timestamp: r.period?.datetimeTo?.utc,
          aqi: pm25ToAqi(r.value),
        }))
        .filter((p) => p.timestamp)
        .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

      if (points.length) return points;
    } catch (e) {
      // try next station
    }
  }
  return [];
}

module.exports = { getOpenAqAirQuality, getPastAqi };