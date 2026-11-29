"""24-hour AQI forecast (and current estimate) for ANY latitude/longitude."""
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


def time_features(times):
    hod, dow, mon = times.hour.to_numpy(), times.day_of_week.to_numpy(), times.month.to_numpy() - 1
    return np.stack([np.sin(2 * np.pi * hod / 24), np.cos(2 * np.pi * hod / 24), np.sin(2 * np.pi * dow / 7),
                     np.cos(2 * np.pi * dow / 7), np.sin(2 * np.pi * mon / 12), np.cos(2 * np.pi * mon / 12)], 1).astype(np.float32)


def _iso(ts):
    return pd.Timestamp(ts).strftime("%Y-%m-%dT%H:%M:00") + IST


class Forecaster:
    def __init__(self, base, provider, bundle, m_nearest=24, k=16, snap_km=2.0):
        self.provider, self.bundle, self.m, self.k, self.snap_km = provider, bundle, m_nearest, k, snap_km
        self.base = Path(base)
        self.vg = json.load(open(Path(base) / "reports/day3/variogram.json"))

    # ---- current estimate -------------------------------------------------
    def snapshot(self, at=None):
        """Latest valid AQI per station (looking back up to 3 h). Returns lat, lon, z, end_time."""
        end = pd.Timestamp(at).floor("h") if at else self.provider.latest_time()
        arr, _ = self.provider.window(end, 3)
        a = arr[:, :, 0]
        z = np.full(len(a), np.nan)
        for h in range(a.shape[1]):  # later hours overwrite earlier ones
            z = np.where(np.isnan(a[:, h]), z, a[:, h])
        v = ~np.isnan(z)
        m = self.provider.meta
        return m["lat"].to_numpy()[v], m["lon"].to_numpy()[v], z[v], end

    def estimate_now(self, lat, lon, at=None):
        slat, slon, z, end = self.snapshot(at)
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
        arr, times = self.provider.window(end, W)
        meta = self.provider.meta
        d = haversine_km(lat, lon, meta["lat"].to_numpy(), meta["lon"].to_numpy())
        if exclude_loc is not None:
            d[exclude_loc] = np.inf
        sel = np.argsort(d)[: self.m]
        sel = sel[np.isfinite(d[sel])]
        slat, slon = meta["lat"].to_numpy()[sel], meta["lon"].to_numpy()[sel]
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
        missing = float(np.isnan(X[:, 0]).mean())
        for f in range(len(feats)):
            X[:, f] = fill_short_gaps(X[:, f])
        if np.isnan(X[:, 0]).any():
            raise InsufficientData(f"too little recent air-quality data near ({lat:.3f}, {lon:.3f}); "
                                   f"{np.isnan(X[:, 0]).mean():.0%} of the last {W} hours are missing")
        last_ok = ~np.isnan(arr[sel, -1, 0])
        nn_km = float(d[sel][last_ok].min()) if last_ok.any() else float(d[sel][0])
        Xs = (X - np.array(sc["mean"])) / np.array(sc["std"])
        Xs[:, 1:] = np.nan_to_num(Xs[:, 1:], nan=0.0)
        x = np.concatenate([Xs, time_features(times)], axis=1).astype(np.float32)[None]
        return x, X, times, {"nearest_station_km": round(nn_km, 1), "input_hours_missing_pct": round(100 * missing, 1),
                             "input_source": "station" if snapped else "interpolated"}

    def expected_error(self, nn_km, source):
        """Typical forecast error (MAE, AQI units) for this kind of location, from the saved evaluations."""
        def load(path):
            try:
                return json.load(open(path))
            except (OSError, ValueError):
                return None
        bt = load(self.base / "reports/day5/backtest.json")
        mt = load(self.base / "models" / self.bundle["version"] / "metrics.json")
        if source == "station" and mt and "test_seen_stations" in mt.get("lstm", {}):
            m = mt[self.bundle["card"].get("best_model", "lstm")]["test_seen_stations"]["mae"]
            return {"mae": round(m, 1), "basis": "station's own readings (test on 2024 data)"}
        if bt:
            for name, lo, hi in (("<5 km", 0, 5), ("5-15 km", 5, 15), ("15-50 km", 15, 50), (">50 km", 50, 1e9)):
                b = bt.get("error_by_distance_to_nearest_other_station", {}).get(name)
                if b and lo <= nn_km < hi:
                    return {"mae": b["model_MAE"], "basis": f"held-out stations about {name} from the nearest other station"}
            return {"mae": bt["model"]["MAE"], "basis": "held-out stations (all distances)"}
        return {"mae": None, "basis": "no evaluation saved yet"}

    def forecast(self, lat, lon, at=None, profile=None, exclude_loc=None):
        end = pd.Timestamp(at).floor("h") if at else self.provider.latest_time()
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
                "expected_error": self.expected_error(q["nearest_station_km"], q["input_source"])}
