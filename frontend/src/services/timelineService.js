import { api } from "../api";

// CHANGE THESE to your real endpoints
const PAST_URL = "/history/aqi";   // should return the last 24 h
const FORECAST_URL = "/ml/forecast"; // should return the next 24 h

const HOUR = 3600000;

function unwrap(d) {
  if (Array.isArray(d)) return d;
  return d?.data ?? d?.forecast ?? d?.history ?? d?.predictions ?? d?.points ?? [];
}

function toPoint(r) {
  const ts = r.timestamp ?? r.time ?? r.datetime ?? r.hour ?? r.date;
  const aqi = r.aqi ?? r.AQI ?? r.predicted_aqi ?? r.pred ?? r.value;
  const t = new Date(ts).getTime();
  if (!Number.isFinite(t) || typeof aqi !== "number" || aqi < 0) return null;
  return { t: Math.round(t / HOUR) * HOUR, aqi: Math.round(aqi) };
}

const clean = (rows) => unwrap(rows).map(toPoint).filter(Boolean);

export async function fetchTimeline(lat, lon) {
  const [past, fc] = await Promise.allSettled([
    api.get(PAST_URL, { params: { lat, lon, hours: 24 } }),
    api.get(FORECAST_URL, { params: { lat, lon, hours: 24 } }),
  ]);

  return {
    past: past.status === "fulfilled" ? clean(past.value.data) : [],
    forecast: fc.status === "fulfilled" ? clean(fc.value.data) : [],
    errors: [
      past.status === "rejected" && "Past 24 h data unavailable",
      fc.status === "rejected" && "Forecast unavailable",
    ].filter(Boolean),
  };
}

// Merge both series into one array and bridge them so the line is continuous.
export function buildTimeline(past, forecast) {
  const map = new Map();
  past.forEach((p) => map.set(p.t, { t: p.t, past: p.aqi }));
  forecast.forEach((p) => {
    const row = map.get(p.t) || { t: p.t };
    row.forecast = p.aqi;
    map.set(p.t, row);
  });
  const rows = [...map.values()].sort((a, b) => a.t - b.t);

  // "Now" is the last real observation, not the browser clock. This matters
  // while your forecast still replays the 2022-2024 dataset.
  const lastPast = [...rows].reverse().find((r) => r.past != null);
  if (lastPast && lastPast.forecast == null) lastPast.forecast = lastPast.past;
  return { rows, nowT: lastPast?.t ?? null };
}