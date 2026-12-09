import { useMemo } from "react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis,
  CartesianGrid, Tooltip, ReferenceLine,
} from "recharts";

const COLOR = "#4f8cff";
const fmt = (t) =>
  new Date(t).toLocaleTimeString("en-IN", {
    hour: "numeric", hour12: true, timeZone: "Asia/Kolkata",
  });

export default function AqiTimelineChart({ rows, nowT, height = 320 }) {
  // make the forecast line start where the observed line ends (no gap)
  const data = useMemo(() => {
    const out = rows.map((r) => ({ ...r }));
    const i = out.findLastIndex((r) => r.past != null && r.t <= nowT);
    if (i >= 0 && out[i].forecast == null) out[i].forecast = out[i].past;
    return out;
  }, [rows, nowT]);

  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
        <defs>
          <linearGradient id="gPast" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={COLOR} stopOpacity={0.55} />
            <stop offset="100%" stopColor={COLOR} stopOpacity={0} />
          </linearGradient>
          <linearGradient id="gFc" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={COLOR} stopOpacity={0.3} />
            <stop offset="100%" stopColor={COLOR} stopOpacity={0} />
          </linearGradient>
        </defs>

        <CartesianGrid vertical={false} strokeOpacity={0.12} />
        <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]}
          tickFormatter={fmt} tickLine={false} axisLine={false} minTickGap={32} />
        <YAxis tickLine={false} axisLine={false} width={44} domain={[0, "auto"]} />
        <Tooltip
          contentStyle={{ background: "#0f1b33", border: "1px solid #2a3b5c", borderRadius: 10, color: "#e6edf7" }}
          labelStyle={{ color: "#9fb0c9" }}
          labelFormatter={(t) => new Date(t).toLocaleString("en-IN", {
            weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
          })}
          formatter={(v, n) => [Math.round(v), n]}
        />
        <ReferenceLine x={nowT} stroke="currentColor" strokeOpacity={0.4}
          strokeDasharray="4 4" label={{ value: "Now", position: "insideTopRight", fontSize: 12 }} />

        <Area type="monotone" dataKey="past" name="Observed" stroke={COLOR}
          strokeWidth={2.5} fill="url(#gPast)" dot={false} connectNulls isAnimationActive={false} />
        <Area type="monotone" dataKey="forecast" name="Forecast" stroke={COLOR}
          strokeWidth={2.5} strokeDasharray="6 4" fill="url(#gFc)" dot={false}
          connectNulls isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}