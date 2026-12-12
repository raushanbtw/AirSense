import { useEffect } from "react";
import { checkAlert } from "../services/alertApi";

export default function useAutoAlert({ userId, aqi, coords, place = "Your location" }) {
  const lat = coords?.latitude ?? coords?.lat;
  const lon = coords?.longitude ?? coords?.lon;

  useEffect(() => {
    const value = Number(aqi);
    if (!userId || lat == null || lon == null || !Number.isFinite(value)) return;

    // once per place per hour (date + hour); the backend also blocks recent duplicates
    const now = new Date();
    const key = `alert-check:${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}:${now.toISOString().slice(0, 13)}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");

    checkAlert(userId, value, {
      place,
      time: now.toISOString(),
      source: "current",
    }).catch(() => sessionStorage.removeItem(key)); // retry if the request failed
  }, [userId, aqi, lat, lon]);
}