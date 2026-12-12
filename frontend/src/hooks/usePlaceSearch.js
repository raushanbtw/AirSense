import { useEffect, useRef, useState } from "react";
import { searchPlaces } from "../services/mlService";

const COORD = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/;

export default function usePlaceSearch(onPick) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0);

  // clears the list AND cancels any search still in flight
  const clear = () => {
    reqId.current++;
    setResults([]);
    setMsg(null);
    setBusy(false);
  };

  const pick = (place) => {
    clear();
    setQuery("");
    onPick(place);
  };

  const run = async (q) => {
    const id = ++reqId.current;
    setBusy(true);
    setMsg(null);
    try {
      const found = await searchPlaces(q);
      if (id !== reqId.current) return;
      setResults(found.slice(0, 5));
      if (!found.length) setMsg("No places found. Try another name.");
    } catch {
      if (id !== reqId.current) return;
      setMsg("Place search failed.");
    }
    setBusy(false);
  };

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || COORD.test(q)) { clear(); return; }
    const t = setTimeout(() => run(q), 300);
    return () => clearTimeout(t);
  }, [query]);

  const submit = () => {
    const q = query.trim();
    if (!q) return;
    const m = q.match(COORD);
    if (m) return pick({ lat: Number(m[1]), lon: Number(m[2]), label: `${m[1]}, ${m[2]}` });
    run(q);
  };

  const detect = () => {
    if (!("geolocation" in navigator)) return setMsg("Location is not supported by this browser.");
    setBusy(true);
    setMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => pick({ lat: pos.coords.latitude, lon: pos.coords.longitude, label: "My current location" }),
      () => {
        setBusy(false);
        setMsg("Could not get your location. Allow location access or search a place.");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return { query, setQuery, results, msg, busy, pick, submit, detect };
}