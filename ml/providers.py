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

    def latest_time(self, min_stations=100):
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


class LiveProvider:
    """
    Real-time hook. Implement `window()` and `latest_time()` with the same contract as DatasetProvider:
      meta   : DataFrame with columns lat, lon, station_name (one row per station)
      window : (array [station, hours, 7], hourly DatetimeIndex in IST); feature order = scaler.json 'features'
               (aqi, pm25_avg, pm10_avg, no2_avg, temperature, humidity, wind_speed); NaN where missing.
    The model was trained on CPCB-style 24-hour rolling averages, so aqi / pm25_avg / pm10_avg / no2_avg here must be
    computed the same way from hourly readings (needs about 96 hours of raw history per station).
    """

    def __init__(self, *a, **k):
        raise NotImplementedError("Implement LiveProvider with your OpenAQ / backend history source (see docstring).")
