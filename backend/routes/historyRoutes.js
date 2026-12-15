const express = require("express");
const { InfluxDB } = require("@influxdata/influxdb-client");
const { getPastAqi } = require("../services/openaqService");

const router = express.Router();
const queryApi = new InfluxDB({
  url: process.env.INFLUX_URL,
  token: process.env.INFLUX_TOKEN,
}).getQueryApi(process.env.INFLUX_ORG);

const HOUR = 3600000;

function km(lat1, lon1, lat2, lon2) {
  const r = (d) => (d * Math.PI) / 180;
  const a =
    Math.sin(r(lat2 - lat1) / 2) ** 2 +
    Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

async function fromInflux(lat, lon, hours) {
  const flux = `
from(bucket: "${process.env.INFLUX_BUCKET}")
  |> range(start: -${hours}h)
  |> filter(fn: (r) => r._measurement == "air_quality" and r.source == "waqi"
       and r.pollutant == "aqi" and r._field == "value")
  |> keep(columns: ["_time", "_value", "location_key"])`;

  const rows = await queryApi.collectRows(flux);

  const keys = [...new Set(rows.map((r) => r.location_key))];
  let best = null;
  for (const k of keys) {
    const [kl, ko] = k.split(",").map(Number);
    const d = km(lat, lon, kl, ko);
    if (!best || d < best.d) best = { k, d };
  }
  if (!best || best.d > 50) return null;

  const buckets = new Map();
  for (const r of rows.filter((r) => r.location_key === best.k)) {
    const t = Math.round(new Date(r._time).getTime() / HOUR) * HOUR;
    const b = buckets.get(t) || { sum: 0, n: 0 };
    b.sum += r._value;
    b.n += 1;
    buckets.set(t, b);
  }
  const data = [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, b]) => ({
      timestamp: new Date(t).toISOString(),
      aqi: Math.round(b.sum / b.n),
    }));

  return data.length ? { data, source: "influx", distanceKm: Math.round(best.d) } : null;
}

// GET /api/history/aqi?lat=..&lon=..&hours=24
router.get("/aqi", async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  const hours = Math.min(Number(req.query.hours) || 24, 72);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return res.status(400).json({ error: "lat and lon are required" });
  }

  // 1. stored data
  try {
    const stored = await fromInflux(lat, lon, hours);
    if (stored && stored.data.length >= 12) return res.json(stored);
  } catch (e) {
    console.error("history/aqi influx:", e.message);
  }

  // 2. OpenAQ fallback
  try {
    const data = await getPastAqi(lat, lon, hours);
    return res.json({ data, source: "openaq" });
  } catch (e) {
    console.error("history/aqi openaq:", e.message);
    return res.status(500).json({ error: "History query failed" });
  }
});

module.exports = router;