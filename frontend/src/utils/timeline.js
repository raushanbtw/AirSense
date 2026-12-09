const HOUR = 3600 * 1000;
const hour = (t) => Math.floor(t / HOUR) * HOUR;

export function mergeSeries(seriesList) {
  // seriesList: [{ id, points: [{t, aqi, isForecast}] }]
  const rows = new Map();

  for (const { id, points } of seriesList) {
    const sorted = [...points].sort((a, b) => a.t - b.t);
    const lastPast = [...sorted].reverse().find((p) => !p.isForecast);

    for (const p of sorted) {
      const t = hour(p.t);
      const row = rows.get(t) ?? { t };
      if (p.isForecast) row[`${id}_fc`] = p.aqi;
      else row[`${id}_past`] = p.aqi;
      rows.set(t, row);
    }

    // connect the two lines at "now"
    if (lastPast) {
      const t = hour(lastPast.t);
      const row = rows.get(t) ?? { t };
      row[`${id}_fc`] = lastPast.aqi;
      rows.set(t, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.t - b.t);
}