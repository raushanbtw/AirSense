#!/usr/bin/env python3
"""
End-to-end check of the whole pipeline (interpolated inputs -> model -> 24 h forecast) against what really happened.
Each test case hides one station, builds the model input from the OTHER stations around it, forecasts, and compares with that
station's true next 24 hours. Prefers never-trained-on (held-out) stations and test-period hours.
  python backtest.py --n 300
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

import registry
from forecaster import Forecaster, InsufficientData
from providers import DatasetProvider


def run(fc, base, n=300, seed=3, hours=(1, 6, 12, 24)):
    prov = fc.provider
    prep = Path(base) / "data/prepared"
    cfg = json.load(open(prep / "config.json"))
    H = fc.bundle["card"]["horizon"]
    rng = np.random.default_rng(seed)
    hold = prov.meta.index[prov.meta["group"] == "holdout"].to_numpy()
    locs = hold if len(hold) else prov.meta.index.to_numpy()
    t_lo, t_hi = cfg["val_end_idx"] + 1, prov.T - H - 1
    P, A, B1, B2, NN, skipped = [], [], [], [], [], 0
    tries = 0
    while len(P) < n and tries < n * 6:
        tries += 1
        loc, ti = int(rng.choice(locs)), int(rng.integers(t_lo, t_hi))
        end = prov.t0 + pd.Timedelta(hours=ti)
        act = prov.actual(loc, end, H + 1)  # hour 0 = now, then the next H hours
        if np.isnan(act).any():
            continue
        try:
            r = fc.forecast(float(prov.meta.loc[loc, "lat"]), float(prov.meta.loc[loc, "lon"]), at=end, exclude_loc=loc)
        except InsufficientData:
            skipped += 1
            continue
        P.append([h["aqi"] for h in r["forecast"]]); A.append(act[1:])
        B1.append([r["current_aqi_estimate"]] * H); B2.append([act[0]] * H); NN.append(r["data_quality"]["nearest_station_km"])
    P, A, B1, B2, NN = map(np.array, (P, A, B1, B2, NN))
    def m(x):
        e = x - A
        return {"MAE": round(float(np.abs(e).mean()), 2), "RMSE": round(float(np.sqrt((e ** 2).mean())), 2),
                **{f"MAE@{h}h": round(float(np.abs(e[:, h - 1]).mean()), 2) for h in hours}}
    out = {"cases": int(len(P)), "skipped_insufficient_data": skipped, "model_version": fc.bundle["version"],
           "model": m(P), "persistence_of_interpolated_input": m(B1), "persistence_of_true_station_value (not available in deployment)": m(B2)}
    buckets = {}
    for name, lo, hi in (("<5 km", 0, 5), ("5-15 km", 5, 15), ("15-50 km", 15, 50), (">50 km", 50, 1e9)):
        mk = (NN >= lo) & (NN < hi)
        if mk.sum() >= 5:
            buckets[name] = {"cases": int(mk.sum()), "model_MAE": round(float(np.abs(P[mk] - A[mk]).mean()), 1),
                             "persistence_interpolated_MAE": round(float(np.abs(B1[mk] - A[mk]).mean()), 1)}
    out["error_by_distance_to_nearest_other_station"] = buckets
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=str(registry.DEFAULT_BASE))
    ap.add_argument("--n", type=int, default=300)
    a = ap.parse_args()
    fc = Forecaster(a.base, DatasetProvider(a.base), registry.load(base=a.base))
    res = run(fc, a.base, a.n)
    print(json.dumps(res, indent=2))
    out = Path(a.base) / "reports/day5"
    out.mkdir(parents=True, exist_ok=True)
    json.dump(res, open(out / "backtest.json", "w"), indent=2)
