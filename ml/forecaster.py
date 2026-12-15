"""24-hour AQI forecast (and current estimate) for ANY latitude/longitude, from a dataset replay or live data."""
import json
from pathlib import Path

import numpy as np
import pandas as pd

import health
from spatial_interp import haversine_km, interpolate

IST = "+05:30"


class InsufficientData(Exception):
    pass


def fill_short_gaps(a, max_gap=6):
    n = np.isnan(a)
    if not n.any() or n.all():
        return a
    idx = np.arange(a.size)
    interp = np.interp(idx, idx[~n], a[~n])
    d = np.diff(np.concatenate(([0], n.astype(np.int8), [0])))
    out = a.copy()
    for s, e in zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1)):
        if e - s <= max_gap and s > 0 and e < a.size:
            out[s:e] = interp[s:e]
    return out


def ffill_tail(a, max_n=3):
    """Live data lags: carry the last value forward for up to max_n missing hours at the very end."""
    out = a.copy()
    valid = np.flatnonzero(~np.isnan(a))
    if len(valid) and 0 < a.size - 1 - valid[-1] <= max_n:
        out[valid[-1] + 1:] = a[valid[-1]]
    return out

def bfill_head(a, max_n=12):
    out = a.copy()
    valid = np.flatnonzero(~np.isnan(a))
    if len(valid) and 0 < valid[0] <= max_n:
        out[:valid[0]] = a[valid[0]]
    return out

def time_features(times):
    hod, dow, mon = times.hour.to_numpy(), times.day_of_week.to_numpy(), times.month.to_numpy() - 1
    return np.stack([np.sin(2 * np.pi * hod / 24), np.cos(2 * np.pi * hod / 24), np.sin(2 * np.pi * dow / 7),
                     np.cos(2 * np.pi * dow / 7), np.sin(2 * np.pi * mon / 12), np.cos(2 * np.pi * mon / 12)], 1).astype(np.float32)


def _iso(ts):
    return pd.Timestamp(ts).strftime("%Y-%m-%dT%H:%M:00") + IST


class Forecaster:
    def __init__(self, base, provider, bundle, m_nearest=24, k=16, snap_km=2.0, max_gap=None, max_missing=0.6):
        self.provider, self.bundle, self.m, self.k, self.snap_km = provider, bundle, m_nearest, k, snap_km
        self.live = hasattr(provider, "window_near")
        self.max_gap = max_gap if max_gap is not None else (36 if self.live else 6)  # live feeds have real outages
        self.max_missing = max_missing
        self.base = Path(base)
        self.vg = json.load(open(Path(base) / "reports/day3/variogram.json"))

    def _end(self, lat, lon, at):
        return pd.Timestamp(at).floor("h") if at else self.provider.latest_time(lat=lat, lon=lon)

    # ---- current estimate -------------------------------------------------
    def snapshot(self, at=None, lat=None, lon=None, params=None, max_stations=8):
        """Latest valid AQI per station (looking back up to 3 h). Returns lat, lon, z, end_time."""
        end = self._end(lat, lon, at)
        if self.live:
            arr, _, meta = self.provider.window_near(lat, lon, end, 3, max_stations=max_stations, params=params)
        else:
            arr, _ = self.provider.window(end, 3)
            meta = self.provider.meta
        a = arr[:, :, 0]
        z = np.full(len(a), np.nan)
        for h in range(a.shape[1]):  # later hours overwrite earlier ones
            z = np.where(np.isnan(a[:, h]), z, a[:, h])
        v = ~np.isnan(z)
        return meta["lat"].to_numpy()[v], meta["lon"].to_numpy()[v], z[v], end

    def snapshot_for_route(self, src, dst, at=None):
        """Station readings along a route. Dataset mode: all stations. Live mode: stations around a few points on the straight line."""
        if not self.live:
            return self.snapshot(at)
        km = float(haversine_km(src[0], src[1], dst[0], dst[1]))
        n = int(min(4, max(2, np.ceil(km / 60) + 1)))
        pts = [(src[0] + (dst[0] - src[0]) * t, src[1] + (dst[1] - src[1]) * t) for t in np.linspace(0, 1, n)]
        seen, la, lo, zz, end = set(), [], [], [], None
        for plat, plon in pts:
            try:
                a, b, z, end = self.snapshot(at, plat, plon, params=("pm25", "pm10"), max_stations=5)
            except InsufficientData:
                continue
            for x, y, v in zip(a, b, z):
                key = (round(float(x), 4), round(float(y), 4))
                if key not in seen:
                    seen.add(key); la.append(x); lo.append(y); zz.append(v)
        return np.array(la), np.array(lo), np.array(zz), end

    def estimate_now(self, lat, lon, at=None):
        slat, slon, z, end = self.snapshot(at, lat, lon)
        if len(z) < 3:
            raise InsufficientData("fewer than 3 stations report data right now")
        e = interpolate([lat], [lon], slat, slon, z, k=self.k, vg=self.vg, powers=[2])
        aqi, nn = float(e["kriging"][0]), float(e["nn_km"][0])
        return {"location": {"lat": lat, "lon": lon}, "time": _iso(end), "method": "ordinary kriging",
                "estimated_aqi": round(aqi), "uncertainty_sd": round(float(e["krig_sd"][0]), 1),
                "nearest_station_km": round(nn, 1), "confidence": "high" if nn <= 25 else "medium" if nn <= 60 else "low",
                **{k: v for k, v in health.classify(aqi).items() if k != "aqi"}}

    # ---- model input for one location ------------------------------------
    def build_input(self, lat, lon, end, exclude_loc=None):
        sc = self.bundle["scaler"]
        feats = sc["features"]
        W = self.bundle["card"]["window"]
        if self.live:
            arr, times, meta = self.provider.window_near(lat, lon, end, W)
        else:
            arr, times = self.provider.window(end, W)
            meta = self.provider.meta
        mlat, mlon = meta["lat"].to_numpy(), meta["lon"].to_numpy()
        d = haversine_km(lat, lon, mlat, mlon)
        if exclude_loc is not None:
            d[exclude_loc] = np.inf
        sel = np.argsort(d)[: self.m]
        sel = sel[np.isfinite(d[sel])]
        slat, slon = mlat[sel], mlon[sel]
        X = np.full((W, len(feats)), np.nan, dtype=np.float64)
        snapped = len(sel) > 0 and d[sel[0]] <= self.snap_km and not np.isnan(arr[sel[0], :, 0]).all()
        if snapped:  # a station is right here: use its own readings, no interpolation
            X = arr[sel[0]].astype(np.float64)
        else:
            for h in range(W):
                for f in range(len(feats)):
                    z = arr[sel, h, f]
                    v = ~np.isnan(z)
                    if v.sum() >= 3:
                        e = interpolate([lat], [lon], slat[v], slon[v], z[v], k=min(self.k, int(v.sum())),
                                        vg=self.vg if f == 0 else None, powers=[2])
                        X[h, f] = e["kriging"][0] if f == 0 else e["idw_p2"][0]
                    elif v.sum() > 0 and self.live:  # live mode has few stations: fall back to the nearest valid one
                        X[h, f] = z[v][np.argmin(d[sel][v])]
        # weather at the searched point (live mode)
        pw = getattr(self.provider, "point_weather", None)
        if pw is not None:
            w = pw(lat, lon, times)
            if w is not None:
                for name in ("temperature", "humidity", "wind_speed"):
                    if name in feats and np.isnan(X[:, feats.index(name)]).all():
                        X[:, feats.index(name)] = w[name].to_numpy()
        missing = float(np.isnan(X[:, 0]).mean())
        extrapolated = 0
        for f in range(len(feats)):
            X[:, f] = fill_short_gaps(X[:, f], self.max_gap)
            filled = ffill_tail(bfill_head(X[:, f]), 6 if self.live else 3)
            if f == 0:
                extrapolated = int(np.isnan(X[:, 0]).sum() - np.isnan(filled).sum())
            X[:, f] = filled
        if np.isnan(X[:, 0]).any() or (self.live and missing > self.max_missing):
            raise InsufficientData(f"too little recent air-quality data near ({lat:.3f}, {lon:.3f}); "
                                   f"{max(missing, np.isnan(X[:, 0]).mean()):.0%} of the last {W} hours are missing or unusable")
        last_ok = ~np.isnan(arr[sel, -1, 0])
        nn_km = float(d[sel][last_ok].min()) if last_ok.any() else float(d[sel][0])
        Xs = (X - np.array(sc["mean"])) / np.array(sc["std"])
        Xs[:, 1:] = np.nan_to_num(Xs[:, 1:], nan=0.0)
        x = np.concatenate([Xs, time_features(times)], axis=1).astype(np.float32)[None]
        return x, X, times, {"nearest_station_km": round(nn_km, 1), "input_hours_missing_pct": round(100 * missing, 1),
                             "input_hours_extrapolated": extrapolated, "input_source": "station" if snapped else "interpolated",
                             "data_source": "live" if self.live else "dataset replay"}

    def expected_error(self, nn_km, snapped, missing_pct=0.0):
        out = self._expected_error(nn_km, snapped)
        if missing_pct > 10:
            out["caveat"] = (f"{missing_pct:.0f}% of the last 72 hours of input were missing and bridged by interpolation, "
                            "so the real error is likely higher than this figure")
        return out

    def _expected_error(self, nn_km, snapped):
        """Typical error (MAE, AQI units) for a forecast like this one, from the measured backtest and model card."""
        if snapped:
            mae = self.bundle["card"].get("test_mae_seen")
            return {"mae": None if mae is None else round(float(mae), 1), "basis": "a station is at this location (Day 2 test error on station data)"}
        try:
            bt = json.load(open(self.base / "reports/day5/backtest.json"))
        except (OSError, ValueError):
            return {"mae": None, "basis": "no backtest available yet (run backtest.py)"}
        for name, lo, hi in (("<5 km", 0, 5), ("5-15 km", 5, 15), ("15-50 km", 15, 50), (">50 km", 50, 1e9)):
            b = bt.get("error_by_distance_to_nearest_other_station", {}).get(name)
            if lo <= nn_km < hi and b:
                return {"mae": b["model_MAE"], "basis": f"backtest on held-out stations {name} from their nearest neighbour"}
        overall = bt.get("model", {}).get("MAE")
        return {"mae": overall, "basis": "overall backtest on held-out stations"}

    def forecast(self, lat, lon, at=None, profile=None, exclude_loc=None):
        end = self._end(lat, lon, at)
        card, sc = self.bundle["card"], self.bundle["scaler"]
        x, X, times, q = self.build_input(lat, lon, end, exclude_loc)
        pred = np.clip(self.bundle["predict_fn"](x) * sc["std"][0] + sc["mean"][0], 0, 500)
        H = card["horizon"]
        ft = pd.date_range(end + pd.Timedelta(hours=1), periods=H, freq="h")
        hours = [{"time": _iso(t), "hours_ahead": i + 1, "aqi": round(float(a)), **{k: v for k, v in health.classify(a).items() if k in ("category", "color")}}
                 for i, (t, a) in enumerate(zip(ft, pred))]
        imax = int(np.argmax(pred))
        conf = "high" if q["nearest_station_km"] <= 10 and q["input_hours_missing_pct"] <= 10 else \
               "medium" if q["nearest_station_km"] <= 60 and q["input_hours_missing_pct"] <= 25 else "low"
        return {"location": {"lat": lat, "lon": lon}, "issued_at": _iso(end), "model_version": self.bundle["version"],
                "current_aqi_estimate": round(float(X[-1, 0])), "forecast": hours,
                "summary": {"max_aqi": int(round(pred[imax])), "max_at": _iso(ft[imax]), "mean_aqi": round(float(pred.mean())),
                            "health": health.advisory(float(pred.max()), profile)},
                "data_quality": {**q, "confidence": conf},
                "expected_error": self.expected_error(q["nearest_station_km"], q["input_source"] == "station", q["input_hours_missing_pct"])}
