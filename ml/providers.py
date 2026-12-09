"""Where the station data comes from. DatasetProvider replays the Day 1 arrays; LiveProvider is the hook for real-time data."""
from pathlib import Path

import numpy as np
import pandas as pd


class DatasetProvider:
    """Serves the prepared historical arrays as if they were live (demo, tests, backtests)."""

    def __init__(self, base):
        prep = Path(base) / "data/prepared"
        import json
        self.t0 = pd.Timestamp(json.load(open(prep / "config.json"))["start_time_ist"])
        coords = pd.read_csv(prep / "station_coords.csv").drop_duplicates("twin_group").reset_index(drop=True)
        self.meta = coords.rename(columns={"latitude": "lat", "longitude": "lon"})
        self.raw = np.load(prep / "series_raw.npy", mmap_mode="r")
        self.rows = self.meta["index"].to_numpy()
        self.T = self.raw.shape[1]

    def latest_time(self, min_stations=100, **_):
        tail = np.asarray(self.raw[self.rows, -1500:, 0])
        ok = np.flatnonzero((~np.isnan(tail)).sum(0) >= min(min_stations, len(self.rows) // 2))
        return self.t0 + pd.Timedelta(hours=int(self.T - 1500 + ok[-1]))

    def _idx(self, t):
        i = int((pd.Timestamp(t).floor("h") - self.t0) / pd.Timedelta(hours=1))
        if not 0 <= i < self.T:
            raise ValueError("time outside the available data")
        return i

    def window(self, end_time, hours):
        """Returns (array [station, hours, features] in raw units with NaN, DatetimeIndex of the hours); last hour = end_time."""
        e = self._idx(end_time)
        if e - hours + 1 < 0:
            raise ValueError("not enough history before that time")
        arr = np.asarray(self.raw[self.rows, e - hours + 1:e + 1, :], dtype=np.float32)
        return arr, pd.date_range(end=self.t0 + pd.Timedelta(hours=e), periods=hours, freq="h")

    def actual(self, loc, start_time, hours):
        s = self._idx(start_time)
        return np.asarray(self.raw[self.rows[loc], s:s + hours, 0], dtype=float)


import os
import time
from concurrent.futures import ThreadPoolExecutor

import requests

import cpcb
from forecaster import InsufficientData, haversine_km

IST_OFFSET = pd.Timedelta(hours=5, minutes=30)


def _read_env(base, key):
    """Fallback: read KEY from ../backend/.env next to the ml folder."""
    try:
        for line in (Path(base).parent / "backend/.env").read_text().splitlines():
            if line.strip().startswith(key + "="):
                return line.split("=", 1)[1].strip().strip("\"'")
    except OSError:
        pass
    return None


class LiveProvider:
    """
    Real-time data from OpenAQ v3 (stations + hourly history) and Open-Meteo (weather at the searched point).
    Builds the same inputs the model was trained on: CPCB-style 24-hour rolling averages of PM2.5, PM10 and NO2, and the AQI
    from them. Only PM2.5, PM10 and NO2 are fetched (the free key allows 60 requests/minute), so the AQI is the highest of those
    sub-indices; ozone, SO2, CO and NH3 are not included.
    """

    OPENAQ = "https://api.openaq.org/v3"
    OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
    PARAMS = ("pm25", "pm10")  # NO2 sensors returned no hourly data for the checked stations; pass params=(..., "no2") to try them

    def __init__(self, base=None, features=None, api_key=None, max_stations=6, radius_m=25000, cache_ttl=1800,
                 http=None, now_fn=None, params=None):
        self.key = api_key or os.environ.get("OPENAQ_API_KEY") or _read_env(base or ".", "OPENAQ_API_KEY")
        if not self.key:
            raise RuntimeError("OPENAQ_API_KEY is not set (export it, or keep it in ../backend/.env)")
        self.features = features or ["aqi", "pm25_avg", "pm10_avg", "no2_avg", "temperature", "humidity", "wind_speed"]
        self.max_stations, self.radius_m, self.ttl = max_stations, radius_m, cache_ttl
        self.PARAMS = tuple(params) if params else self.PARAMS
        self.http = http or requests
        self.now_fn = now_fn or (lambda: pd.Timestamp.now(tz="Asia/Kolkata").tz_localize(None))
        self._cache = {}

    # ---- http with cache and one retry on rate limit ----
    def _fetch(self, url, params, headers=None, ttl=None):
        k = (url, tuple(sorted((a, str(b)) for a, b in params.items())))
        hit = self._cache.get(k)
        if hit and time.time() - hit[0] < (ttl or self.ttl):
            return hit[1]
        for attempt in range(2):
            r = self.http.get(url, headers=headers or {}, params=params, timeout=15)
            if r.status_code == 429 and attempt == 0:
                time.sleep(min(float(r.headers.get("x-ratelimit-reset", 10)) + 0.5, 30))
                continue
            r.raise_for_status()
            break
        data = r.json()
        self._cache[k] = (time.time(), data)
        return data

    def _openaq(self, path, params, ttl=None):
        return self._fetch(self.OPENAQ + path, params, {"X-API-Key": self.key}, ttl)

    def latest_time(self, lat=None, lon=None, **_):
        """Last COMPLETE hour (IST label): at 15:20 the 14:00-15:00 hour is the newest finished one."""
        return self.now_fn().floor("h") - pd.Timedelta(hours=1)

    # ---- stations ----
    def _stations(self, lat, lon, max_stations):
        rl, ro = round(lat * 20) / 20, round(lon * 20) / 20  # coarse centre so nearby searches share the cache
        res = self._openaq("/locations", {"coordinates": f"{rl:.2f},{ro:.2f}", "radius": self.radius_m, "limit": 100}, ttl=6 * 3600).get("results", [])
        if len(res) < 3:  # sparse area: widen to a box of about +-110 km
            res = self._openaq("/locations", {"bbox": f"{ro - 1:.2f},{rl - 1:.2f},{ro + 1:.2f},{rl + 1:.2f}", "limit": 100}, ttl=6 * 3600).get("results", [])
        out = []
        for l in res:
            c = l.get("coordinates") or {}
            if c.get("latitude") is None or l.get("isMobile"):
                continue
            picks = {}
            for s in l.get("sensors", []):
                par = s.get("parameter") or {}
                if par.get("name") in self.PARAMS and "g/m" in str(par.get("units")):
                    picks.setdefault(par["name"], []).append(s["id"])
            if not picks:
                continue
            out.append({"name": l.get("name"), "lat": c["latitude"], "lon": c["longitude"],
                        "dist": float(haversine_km(lat, lon, c["latitude"], c["longitude"])), "picks": {k: v[:2] for k, v in picks.items()}})
        return sorted(out, key=lambda x: x["dist"])[:max_stations]

    def _hourly(self, sensor_id, start, end):
        data = self._openaq(f"/sensors/{sensor_id}/hours", {
            "datetime_from": (start - IST_OFFSET).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "datetime_to": (end + pd.Timedelta(hours=1) - IST_OFFSET).strftime("%Y-%m-%dT%H:%M:%SZ"), "limit": 500})
        vals = {}
        for row in data.get("results", []):
            v = row.get("value")
            loc = ((row.get("period") or {}).get("datetimeFrom") or {}).get("local")
            if v is None or loc is None or v < 0:
                continue
            vals[pd.Timestamp(loc).tz_localize(None).floor("h")] = float(v)
        return pd.Series(vals, dtype=float)

    def _station_features(self, st, idx, params):
        cols = {}
        for p in params:
            x = pd.Series(np.nan, index=idx)
            for sid in sorted(st["picks"].get(p, []), reverse=True):  # duplicate sensors: many are dead, use the first with data
                try:
                    got = self._hourly(sid, idx[0], idx[-1])
                except Exception:  # one dead sensor must not break the forecast
                    continue
                if len(got):
                    x = got.reindex(idx)
                    break
            cols[p] = x.where(x < 1000) if p in ("pm25", "pm10") else x
        roll = pd.DataFrame(cols, index=idx).rolling(24, min_periods=12).mean()
        out = pd.DataFrame(np.nan, index=idx, columns=self.features)
        out["aqi"] = cpcb.aqi_from_averages(roll)
        for p, f in (("pm25", "pm25_avg"), ("pm10", "pm10_avg"), ("no2", "no2_avg")):
            if p in roll.columns and f in out.columns:
                out[f] = roll[p]
        return out

    def window_near(self, lat, lon, end, hours, max_stations=None, params=None):
        """Inputs for the stations around (lat, lon): (array [station, hours, features], hourly DatetimeIndex, meta DataFrame)."""
        end = pd.Timestamp(end).floor("h")
        stations = self._stations(lat, lon, max_stations or self.max_stations)
        if not stations:
            raise InsufficientData("no OpenAQ monitoring station found near this location")
        idx = pd.date_range(end - pd.Timedelta(hours=hours - 1 + 24), end, freq="h")
        params = params or self.PARAMS
        with ThreadPoolExecutor(max_workers=4) as ex:
            frames = list(ex.map(lambda st: self._station_features(st, idx, params), stations))
        arr = np.stack([f.iloc[-hours:][self.features].to_numpy(dtype=np.float32) for f in frames])
        meta = pd.DataFrame({"lat": [s["lat"] for s in stations], "lon": [s["lon"] for s in stations],
                             "station_name": [s["name"] for s in stations], "distance_km": [round(s["dist"], 1) for s in stations]})
        return arr, idx[-hours:], meta

    # ---- weather at the searched point ----
    def point_weather(self, lat, lon, times):
        try:
            d = self._fetch(self.OPEN_METEO, {"latitude": round(lat, 2), "longitude": round(lon, 2), "past_days": 5, "forecast_days": 1,
                                              "hourly": "temperature_2m,relative_humidity_2m,wind_speed_10m", "wind_speed_unit": "ms",
                                              "timezone": "Asia/Kolkata"}, ttl=3600)["hourly"]
            df = pd.DataFrame({"temperature": d["temperature_2m"], "humidity": d["relative_humidity_2m"], "wind_speed": d["wind_speed_10m"]},
                              index=pd.to_datetime(d["time"]))
            return df.reindex(pd.DatetimeIndex(times))
        except Exception:
            return None
