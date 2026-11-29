import { useEffect, useState } from "react";
import { getForecast, mlErrorMessage } from "../services/mlService";

export default function useForecast(coords, profile = {}) {
  const [state, setState] = useState({ data: null, loading: false, error: null });
  const lat = coords?.latitude;
  const lon = coords?.longitude;
  const profileKey = JSON.stringify(profile);

  useEffect(() => {
    if (lat == null || lon == null) {
      setState({ data: null, loading: false, error: null });
      return undefined;
    }
    let cancelled = false;
    setState({ data: null, loading: true, error: null });
    getForecast(lat, lon, profile)
      .then((data) => !cancelled && setState({ data, loading: false, error: null }))
      .catch((err) => !cancelled && setState({ data: null, loading: false, error: mlErrorMessage(err) }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lon, profileKey]);

  return state;
}
