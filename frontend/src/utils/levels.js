// [low max, moderate max]: above the second number = High. Edit freely.
const LIMITS = {
  aqi:      [50, 100],   // AQI sub-index (WAQI)
  pm25:     [30, 90],    // µg/m³
  pm10:     [100, 250],  // µg/m³
  o3:       [100, 168],  // µg/m³
  no2:      [80, 180],   // µg/m³
  co:       [2, 10],     // mg/m³
  temp:     [18, 32],    // °C
  humidity: [30, 60],    // %
  wind:     [2, 8],      // m/s
};

export const LEVEL_LABEL = { low: "Low", moderate: "Moderate", high: "High" };

export function getLevel(key, value, unit = "") {
  if (!Number.isFinite(value)) return null;
  let k = key;
  let v = value;
  if (/aqi/i.test(unit)) k = "aqi";                 // sub-index values
  else if (key === "co" && /µg|ug/i.test(unit)) v = value / 1000; // µg/m³ -> mg/m³
  const lim = LIMITS[k];
  if (!lim) return null;
  return v <= lim[0] ? "low" : v <= lim[1] ? "moderate" : "high";
}