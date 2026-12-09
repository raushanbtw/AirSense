import { api } from "../api";

const FLAGS = ["asthma", "heart_disease", "elderly", "child", "pregnant"];

export async function getForecast(lat, lon, profile = {}) {
  const params = { lat, lon };
  FLAGS.forEach((f) => {
    if (profile[f]) params[f] = true;
  });
  const { data } = await api.get("/ml/forecast", { params, timeout: 60000 });
  return data;
}

export async function compareRoutes(source, destination) {
  const { data } = await api.post("/ml/routes/compare", { source, destination }, { timeout: 90000 });
  return data;
}

function normalizePlaces(data) {
  const raw = Array.isArray(data) ? data : data?.results || data?.places || data?.locations || data?.data || [];
  return (Array.isArray(raw) ? raw : [])
    .map((p) => {
      const lat = p.lat ?? p.latitude ?? p.coords?.latitude ?? p.coordinates?.lat;
      const lon = p.lon ?? p.lng ?? p.longitude ?? p.coords?.longitude ?? p.coordinates?.lon;
      const label = p.label || p.displayName || p.display_name || [p.name, p.state, p.country].filter(Boolean).join(", ");
      return { lat: Number(lat), lon: Number(lon), label };
    })
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

export async function searchPlaces(query) {
  const { data } = await api.get("/geocode", { params: { q: query } });
  return normalizePlaces(data);
}

export function mlErrorMessage(err) {
  const detail = err?.response?.data?.detail;
  if (Array.isArray(detail)) return "Location is outside the supported area (India).";
  if (typeof detail === "string") return detail;
  if (err?.code === "ECONNABORTED") return "The service took too long to answer.";
  return "Forecast service is not reachable.";
}

export async function getHistory(lat, lon, hours = 24) {
  const { data } = await api.get("/ml/history", { params: { lat, lon, hours }, timeout: 90000 });
  return data;
}
