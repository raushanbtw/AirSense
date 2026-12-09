import { useEffect, useState, useCallback } from "react";
import { fetchTimeline, buildTimeline } from "../services/timelineService";

export default function useAqiTimeline(coords) {
  const [state, setState] = useState({ rows: [], nowT: null, errors: [], loading: false });

  const load = useCallback(async () => {
    if (!coords) return;
    setState((s) => ({ ...s, loading: true }));
    const { past, forecast, errors } = await fetchTimeline(coords.latitude, coords.longitude);
    const { rows, nowT } = buildTimeline(past, forecast);
    setState({ rows, nowT, errors, loading: false });
  }, [coords?.latitude, coords?.longitude]);

  useEffect(() => { load(); }, [load]);

  return { ...state, reload: load };
}