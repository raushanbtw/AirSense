import { useEffect, useState, useCallback } from "react";
import { fetchTimeline, buildTimeline } from "../services/timelineService";

const cache = new Map(); // survives page switches, cleared on browser refresh

export default function useAqiTimeline(coords) {
  const lat = coords?.latitude, lon = coords?.longitude;
  const key = coords ? `${lat.toFixed(3)},${lon.toFixed(3)}` : null;

  const [state, setState] = useState(() => ({
    rows: [], nowT: null, errors: [], loading: false,
    ...(key && cache.get(key)),
  }));

  const load = useCallback(async (force = false) => {
    if (!key) return;
    if (!force && cache.has(key)) {
      setState({ ...cache.get(key), loading: false });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    const { past, forecast, errors } = await fetchTimeline(lat, lon);
    const { rows, nowT } = buildTimeline(past, forecast);
    const data = { rows, nowT, errors };
    if (rows.some((r) => r.past != null)) cache.set(key, data);
    setState({ ...data, loading: false });
  }, [key, lat, lon]);

  useEffect(() => { load(); }, [load]);

  return { ...state, reload: () => load(true) };
}