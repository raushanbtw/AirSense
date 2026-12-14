const PM25 = [[0,30,0,50],[30,60,50,100],[60,90,100,200],[90,120,200,300],[120,250,300,400],[250,1e9,400,500]];
const PM10 = [[0,50,0,50],[50,100,50,100],[100,250,100,200],[250,350,200,300],[350,430,300,400],[430,1e9,400,500]];

function sub(c, bp) {
  if (typeof c !== "number") return null;
  for (const [cl, ch, il, ih] of bp)
    if (c <= ch) return Math.round(il + ((c - cl) * (ih - il)) / (ch - cl));
  return 500;
}

export function getCurrentAir(data) {
  if (!data) return null;

  const w = data.airQuality?.waqi;
  if (w) return w; // nearby WAQI station

  const o = data.airQuality?.openaq;
  if (!o) return null;

  const entries = Object.entries(o.pollutants || {});
  if (!entries.length) return null;

  const first = entries[0][1];
  const station = data.station ?? {
    name: first.station,
    distanceKm: first.distanceKm,
    latitude: first.stationLatitude,
    longitude: first.stationLongitude,
  };

  const computed = Math.max(
    ...[sub(o.pollutants.pm25?.value, PM25), sub(o.pollutants.pm10?.value, PM10)]
      .filter((v) => v !== null),
    -1
  );
  const aqi = typeof data.aqi === "number" ? data.aqi : computed >= 0 ? computed : null;

  return {
    source: "openaq",
    aqi,
    station,
    timestamp: first.timestamp ?? null,
    pollutantUnit: "µg/m³",
    pollutants: Object.fromEntries(entries.map(([k, p]) => [k, p.value])),
  };
}