import { api } from "../api";

const PAST_URL = "/history/aqi";
const FORECAST_URL = "/ml/forecast";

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

  const pastPts = past.status === "fulfilled" ? clean(past.value.data) : [];
  let fcPts = fc.status === "fulfilled" ? clean(fc.value.data) : [];

  // forecast still replays 2022-2024 data: shift it to start right after "now"
  if (pastPts.length && fcPts.length) {
    fcPts.sort((a, b) => a.t - b.t);
    const lastT = Math.max(...pastPts.map((p) => p.t));
    const offset = lastT + HOUR - fcPts[0].t;
    if (Math.abs(offset) > 2 * HOUR) fcPts = fcPts.map((p) => ({ ...p, t: p.t + offset }));
  }

  return {
    past: pastPts,
    forecast: fcPts,
    errors: [
      past.status === "rejected" && "Past 24 h data unavailable",
      fc.status === "rejected" && "Forecast unavailable",
    ].filter(Boolean),
  };
}

// Merge both series into one array and bridge them so the line is continuous.
const FADE_HOURS = 6; // how long the correction takes to fade out

export function buildTimeline(past, forecast) {
  const lastPast = past.reduce((a, b) => (!a || b.t > a.t ? b : a), null);
  const nowT = lastPast?.t ?? null;

  const future = forecast
    .filter((p) => nowT == null || p.t > nowT)
    .sort((a, b) => a.t - b.t);

  // gap between the real current AQI and the model's first predicted hour
  const offset = lastPast && future.length ? lastPast.aqi - future[0].aqi : 0;

  const map = new Map();
  past.forEach((p) => map.set(p.t, { t: p.t, past: p.aqi }));

  future.forEach((p, i) => {
    const weight = Math.max(0, 1 - i / FADE_HOURS); // 1 -> 0 over FADE_HOURS
    const row = map.get(p.t) || { t: p.t };
    row.forecast = Math.max(0, Math.round(p.aqi + offset * weight));
    map.set(p.t, row);
  });

  // the forecast line starts at the real current AQI
  if (lastPast) map.get(nowT).forecast = lastPast.aqi;

  const rows = [...map.values()].sort((a, b) => a.t - b.t);
  return { rows, nowT };
}