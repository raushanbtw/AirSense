import {
  ResponsiveContainer, ComposedChart, Area, XAxis, YAxis,
  Tooltip, ReferenceLine, ReferenceArea, CartesianGrid,
} from "recharts";
import { CPCB_BANDS, aqiCategory } from "../utils/aqiColors";

const fmtTime = (t) =>
  new Date(t).toLocaleTimeString("en-IN", {
    hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata",
  });

const fmtDay = (t) =>
  new Date(t).toLocaleDateString("en-IN", {
    day: "numeric", month: "short", timeZone: "Asia/Kolkata",
  });

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const isPast = row.past != null;
  const value = isPast ? row.past : row.forecast;
  const cat = aqiCategory(value);
  return (
    <div style={{ background: "#fff", color: "#222", border: "1px solid #ddd",
                  borderRadius: 8, padding: "8px 12px", fontSize: 13 }}>
      <div style={{ fontWeight: 600 }}>{fmtDay(label)}, {fmtTime(label)}</div>
      <div>
        <span style={{ color: cat.color, fontWeight: 700 }}>AQI {value}</span> · {cat.label}
      </div>
      <div style={{ opacity: 0.6 }}>{isPast ? "Observed" : "Forecast"}</div>
    </div>
  );
}

export default function AqiTimelineChart({ rows, nowT }) {
  if (!rows.length) return null;

  const values = rows.flatMap((r) => [r.past, r.forecast]).filter((v) => v != null);
  const yMax = Math.max(100, Math.ceil((Math.max(...values) + 20) / 50) * 50);
  const visibleBands = CPCB_BANDS.map((b, i) => ({
    y1: i === 0 ? 0 : CPCB_BANDS[i - 1].max,
    y2: Math.min(b.max, yMax),
    color: b.color,
  })).filter((b) => b.y1 < yMax);

  return (
    <div style={{ width: "100%", height: 340 }}>
      <ResponsiveContainer>
        <ComposedChart data={rows} margin={{ top: 16, right: 16, left: -8, bottom: 0 }}>
          <defs>
            <linearGradient id="pastFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="fcFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#a855f7" stopOpacity={0.25} />
              <stop offset="100%" stopColor="#a855f7" stopOpacity={0.02} />
            </linearGradient>
          </defs>

          {visibleBands.map((b, i) => (
            <ReferenceArea key={i} y1={b.y1} y2={b.y2} fill={b.color} fillOpacity={0.07} />
          ))}

          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#8884" />
          <XAxis
            dataKey="t" type="number" scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={fmtTime} minTickGap={36} tick={{ fontSize: 12 }}
          />
          <YAxis domain={[0, yMax]} tick={{ fontSize: 12 }} width={44} />
          <Tooltip content={<CustomTooltip />} />

          {nowT && (
            <ReferenceLine x={nowT} stroke="#888" strokeDasharray="4 4"
              label={{ value: "Now", position: "top", fontSize: 12, fill: "#888" }} />
          )}

          <Area type="monotone" dataKey="past" stroke="#3b82f6" strokeWidth={2.5}
                fill="url(#pastFill)" dot={false} connectNulls={false} isAnimationActive />
          <Area type="monotone" dataKey="forecast" stroke="#a855f7" strokeWidth={2.5}
                strokeDasharray="6 4" fill="url(#fcFill)" dot={false}
                connectNulls={false} isAnimationActive />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}