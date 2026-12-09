export const CPCB_BANDS = [
  { max: 50,  label: "Good",         color: "#2e9e4f" },
  { max: 100, label: "Satisfactory", color: "#8bc34a" },
  { max: 200, label: "Moderate",     color: "#f2c230" },
  { max: 300, label: "Poor",         color: "#f08a24" },
  { max: 400, label: "Very Poor",    color: "#e0443e" },
  { max: 500, label: "Severe",       color: "#8e1b3a" },
];

export function aqiCategory(aqi) {
  return CPCB_BANDS.find((b) => aqi <= b.max) || CPCB_BANDS[CPCB_BANDS.length - 1];
}

// Three moods for the banner image: good, moderate ("average") and poor ("bad")
export function aqiMood(aqi) {
  if (typeof aqi !== "number") return "none";
  if (aqi <= 50) return "good";
  if (aqi <= 100) return "moderate";
  return "poor";
}

export function formatTime(iso) {
  if (!iso) return "unknown time";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "unknown time" : date.toLocaleString();
}