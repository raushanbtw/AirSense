#!/usr/bin/env python3
"""
AirSense - Milestone 2, Day 1: dataset analysis and preprocessing.

Reads the cleaned hourly Parquet (one row per station per hour, IST), keeps stations
with enough coverage, cleans invalid values, fills only SHORT gaps, scales the data,
splits it by time and by station, and writes compact arrays for LSTM/GRU training.

Run from the ml folder:   python prepare_data.py
Needs: pandas numpy duckdb pyarrow matplotlib
"""
import argparse
import json
import warnings
from pathlib import Path

import duckdb
import matplotlib
import numpy as np
import pandas as pd

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

warnings.filterwarnings("ignore", category=RuntimeWarning)

# aqi MUST stay first: it is the forecast target
FEATURES = ["aqi", "pm25_avg", "pm10_avg", "no2_avg", "temperature", "humidity", "wind_speed"]
# values outside (low, high) are treated as invalid. 999.9 / 499.9 remove the capped sentinels.
LIMITS = {
    "aqi": (0, 500), "pm25_avg": (0, 999.9), "pm10_avg": (0, 999.9), "no2_avg": (0, 499.9),
    "temperature": (-10, 55), "humidity": (0, 100), "wind_speed": (0, 40),
}


def fill_short_gaps(a, max_gap):
    """Linearly fill NaN runs of <= max_gap hours that have valid values on both sides."""
    n = np.isnan(a)
    if not n.any() or n.all():
        return a, 0
    idx = np.arange(a.size)
    interp = np.interp(idx, idx[~n], a[~n])
    d = np.diff(np.concatenate(([0], n.astype(np.int8), [0])))
    starts, ends = np.flatnonzero(d == 1), np.flatnonzero(d == -1)
    out, filled = a.copy(), 0
    for s, e in zip(starts, ends):
        if e - s <= max_gap and s > 0 and e < a.size:
            out[s:e] = interp[s:e]
            filled += e - s
    return out, filled


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=str(Path.home() / "CODING/Infosys/AirSense/ml"))
    ap.add_argument("--src", default=None, help="cleaned parquet (default: base/data/processed/cleaned22_24.parquet)")
    ap.add_argument("--window", type=int, default=72)
    ap.add_argument("--horizon", type=int, default=24)
    ap.add_argument("--min-coverage", type=float, default=0.70)
    ap.add_argument("--max-gap", type=int, default=6)
    ap.add_argument("--holdout-frac", type=float, default=0.15)
    ap.add_argument("--train-end", default="2024-05-31 23:00")
    ap.add_argument("--val-end", default="2024-08-31 23:00")
    ap.add_argument("--train-stride", type=int, default=3)
    ap.add_argument("--val-stride", type=int, default=3)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    base = Path(args.base)
    src = Path(args.src) if args.src else base / "data/processed/cleaned22_24.parquet"
    out_dir, rep_dir = base / "data/prepared", base / "reports/day1"
    out_dir.mkdir(parents=True, exist_ok=True)
    rep_dir.mkdir(parents=True, exist_ok=True)
    log = []

    def say(msg):
        print(msg)
        log.append(msg)

    F = len(FEATURES)
    t0 = pd.Timestamp("2022-01-01 00:00")
    times = pd.date_range(t0, "2024-12-31 23:00", freq="h")  # IST
    T = len(times)

    # ---------- 1. choose stations by coverage ----------
    con = duckdb.connect()
    con.execute("SET memory_limit='3GB'")
    con.execute(f"CREATE VIEW t AS SELECT * FROM read_parquet('{src}')")
    cov = con.execute(
        "SELECT station_id, ANY_VALUE(station_name) AS station_name, ANY_VALUE(city_name) AS city_name, "
        "ANY_VALUE(state_name) AS state_name, COUNT(aqi) AS n_aqi FROM t GROUP BY 1"
    ).df()
    cov["coverage"] = cov["n_aqi"] / T
    keep = cov[cov["coverage"] >= args.min_coverage].sort_values("station_id").reset_index(drop=True)
    S = len(keep)
    say(f"Stations in file: {len(cov)} | kept (AQI coverage >= {args.min_coverage:.0%}): {S}")
    if S < 5:
        raise SystemExit("Too few stations passed the coverage filter; lower --min-coverage.")

    # ---------- 2. load only those stations and needed columns ----------
    ids = ",".join("'%s'" % s.replace("'", "''") for s in keep["station_id"])
    df = con.execute(f"SELECT station_id, hour, {', '.join(FEATURES)} FROM t WHERE station_id IN ({ids})").df()
    say(f"Rows loaded: {len(df):,}")

    # ---------- 3. clean invalid values ----------
    for c, (lo, hi) in LIMITS.items():
        bad = (df[c] < lo) | (df[c] > hi)
        say(f"Invalid {c}: {int(bad.sum()):,} values set to missing (outside {lo}..{hi})")
        df.loc[bad, c] = np.nan
    before = len(df)
    df = df.drop_duplicates(["station_id", "hour"])
    say(f"Duplicate (station, hour) rows removed: {before - len(df)}")

    # ---------- 4. align to one hourly grid: array [station, hour, feature] ----------
    sid2i = {s: i for i, s in enumerate(keep["station_id"])}
    si = df["station_id"].map(sid2i).to_numpy()
    ti = (df["hour"].to_numpy().astype("datetime64[h]") - np.datetime64(t0, "h")).astype(int)
    ok = (ti >= 0) & (ti < T)
    X = np.full((S, T, F), np.nan, dtype=np.float32)
    X[si[ok], ti[ok]] = df.loc[ok, FEATURES].to_numpy(dtype=np.float32)
    del df
    missing_before = np.isnan(X).reshape(-1, F).mean(0) * 100

    # ---------- 5. fill short gaps only ----------
    total_filled = 0
    for i in range(S):
        for f in range(F):
            X[i, :, f], n = fill_short_gaps(X[i, :, f], args.max_gap)
            total_filled += n
    say(f"Hours filled by interpolation (gaps <= {args.max_gap} h): {total_filled:,}")

    # ---------- 6. time features (IST) ----------
    hod, dow, mon = times.hour.to_numpy(), times.dayofweek.to_numpy(), times.month.to_numpy() - 1
    tf = np.stack([
        np.sin(2 * np.pi * hod / 24), np.cos(2 * np.pi * hod / 24),
        np.sin(2 * np.pi * dow / 7), np.cos(2 * np.pi * dow / 7),
        np.sin(2 * np.pi * mon / 12), np.cos(2 * np.pi * mon / 12),
    ], axis=1).astype(np.float32)

    # ---------- 7. station split: hold out some stations (never Patna) ----------
    rng = np.random.default_rng(args.seed)
    is_patna = keep["city_name"].str.lower().eq("patna").to_numpy()
    cand = np.flatnonzero(~is_patna)
    n_hold = int(round(args.holdout_frac * S))
    hold = rng.choice(cand, size=min(n_hold, len(cand)), replace=False)
    holdout = np.zeros(S, bool)
    holdout[hold] = True
    seen = ~holdout
    say(f"Seen stations: {int(seen.sum())} | held-out (never trained on): {int(holdout.sum())} | Patna stations (kept in training): {int(is_patna.sum())}")

    # ---------- 8. time split + scaler fitted on TRAIN only ----------
    t_train = int((pd.Timestamp(args.train_end) - t0) / pd.Timedelta(hours=1))
    t_val = int((pd.Timestamp(args.val_end) - t0) / pd.Timedelta(hours=1))
    tr = X[seen][:, : t_train + 1, :].reshape(-1, F)
    mean, std = np.nanmean(tr, 0), np.nanstd(tr, 0)
    std[std < 1e-6] = 1.0
    del tr
    Xs = ((X - mean) / std).astype(np.float32)
    Xs[:, :, 1:] = np.nan_to_num(Xs[:, :, 1:], nan=0.0)  # missing non-target inputs -> train mean (0)
    # aqi stays NaN where missing; windows containing a missing aqi are never indexed

    # ---------- 9. valid forecast windows ----------
    L = args.window + args.horizon
    bad = np.isnan(X[:, :, 0]).astype(np.int32)
    cs = np.concatenate([np.zeros((S, 1), np.int32), np.cumsum(bad, axis=1)], axis=1)
    valid = (cs[:, L:] - cs[:, :-L]) == 0  # [S, T-L+1]
    t_start = np.arange(T - L + 1)
    t_end = t_start + L - 1
    def to_idx(mask):
        s, t = np.nonzero(mask)
        return (s.astype(np.int64) * T + t).astype(np.int64)

    seen_col = seen[:, None]
    hold_col = holdout[:, None]
    in_train = (t_end <= t_train)[None, :] & (t_start % args.train_stride == 0)[None, :]
    in_val = ((t_end > t_train) & (t_end <= t_val))[None, :] & (t_start % args.val_stride == 0)[None, :]
    in_test = (t_end > t_val)[None, :]
    idx = {
        "train_idx": to_idx(valid & seen_col & in_train),
        "val_idx": to_idx(valid & seen_col & in_val),
        "test_idx": to_idx(valid & seen_col & in_test),
        "test_unseen_idx": to_idx(valid & hold_col & in_test),
    }
    for k, v in idx.items():
        say(f"{k}: {len(v):,} windows")
        if len(v) == 0:
            say(f"  WARNING: {k} is empty - check the split dates / coverage")

    # ---------- 10. save ----------
    np.save(out_dir / "series.npy", Xs)          # scaled [station, hour, feature]
    np.save(out_dir / "series_raw.npy", X)       # original units, for plots and AQI-band metrics
    np.save(out_dir / "time_feats.npy", tf)      # [hour, 6] sin/cos hour, weekday, month (IST)
    for k, v in idx.items():
        np.save(out_dir / f"{k}.npy", v)
    keep.assign(index=np.arange(S), group=np.where(holdout, "holdout", "seen"), is_patna=is_patna).to_csv(
        out_dir / "stations.csv", index=False)
    json.dump({"features": FEATURES, "mean": mean.tolist(), "std": std.tolist()}, open(out_dir / "scaler.json", "w"), indent=2)
    json.dump({
        "window": args.window, "horizon": args.horizon, "n_stations": S, "n_hours": T, "n_features": F,
        "start_time_ist": str(t0), "train_end_idx": t_train, "val_end_idx": t_val,
        "train_end": args.train_end, "val_end": args.val_end, "max_gap": args.max_gap,
        "min_coverage": args.min_coverage, "index_formula": "station = idx // n_hours ; t = idx % n_hours ; "
        "input = series[station, t : t+window] (+ time_feats) ; target = series[station, t+window : t+window+horizon, 0]",
    }, open(out_dir / "config.json", "w"), indent=2)

    # ---------- 11. graphs ----------
    plt.rcParams.update({"figure.dpi": 110, "axes.grid": True, "grid.alpha": 0.3})
    # a) station coverage
    plt.figure(figsize=(7, 4))
    plt.hist(cov["coverage"] * 100, bins=30, color="#4c78a8")
    plt.axvline(args.min_coverage * 100, color="red", ls="--", label=f"cut-off {args.min_coverage:.0%}")
    plt.xlabel("AQI hours available (% of 3 years)"); plt.ylabel("stations"); plt.title("Station data coverage"); plt.legend()
    plt.tight_layout(); plt.savefig(rep_dir / "1_station_coverage.png"); plt.close()
    # b) missing per feature
    plt.figure(figsize=(7, 4))
    plt.bar(FEATURES, missing_before, color="#f58518")
    plt.ylabel("% missing (kept stations, before gap filling)"); plt.title("Missing data per feature"); plt.xticks(rotation=30)
    plt.tight_layout(); plt.savefig(rep_dir / "2_missing_per_feature.png"); plt.close()
    # c) AQI distribution
    a = X[:, ::4, 0].ravel(); a = a[~np.isnan(a)]
    plt.figure(figsize=(7, 4))
    plt.hist(a, bins=60, color="#54a24b")
    for v in (50, 100, 200, 300, 400):
        plt.axvline(v, color="gray", ls=":")
    plt.xlabel("AQI"); plt.ylabel("hours"); plt.title("AQI distribution (CPCB bands marked)")
    plt.tight_layout(); plt.savefig(rep_dir / "3_aqi_distribution.png"); plt.close()
    # d) monthly mean AQI, all stations vs Patna
    m_all = pd.Series(np.nanmean(X[:, :, 0], 0), index=times).resample("MS").mean()
    plt.figure(figsize=(8, 4))
    plt.plot(m_all.index, m_all.values, marker="o", label="all kept stations")
    if is_patna.any():
        m_p = pd.Series(np.nanmean(X[is_patna][:, :, 0], 0), index=times).resample("MS").mean()
        plt.plot(m_p.index, m_p.values, marker="o", label="Patna stations")
    plt.ylabel("mean AQI"); plt.title("Monthly mean AQI (seasonality)"); plt.legend()
    plt.tight_layout(); plt.savefig(rep_dir / "4_monthly_mean_aqi.png"); plt.close()
    # e) example series: best-covered Patna station (or best station overall), winter
    pool = keep[is_patna] if is_patna.any() else keep
    ex = int(pool["coverage"].idxmax())
    w0, w1 = pd.Timestamp("2023-11-01"), pd.Timestamp("2024-02-28")
    sel = (times >= w0) & (times <= w1)
    plt.figure(figsize=(9, 4))
    plt.plot(times[sel], X[ex, sel, 0], lw=1)
    plt.ylabel("AQI"); plt.title(f"AQI, winter 2023-24: {keep.loc[ex, 'station_name']}")
    plt.tight_layout(); plt.savefig(rep_dir / "5_example_station_winter.png"); plt.close()
    # f) correlation heatmap
    sample = pd.DataFrame(X[:, ::6, :].reshape(-1, F), columns=FEATURES).dropna(how="all")
    corr = sample.corr()
    plt.figure(figsize=(6.5, 5.5))
    plt.imshow(corr.values, cmap="coolwarm", vmin=-1, vmax=1)
    plt.xticks(range(F), FEATURES, rotation=45, ha="right"); plt.yticks(range(F), FEATURES)
    for i in range(F):
        for j in range(F):
            plt.text(j, i, f"{corr.values[i, j]:.2f}", ha="center", va="center", fontsize=7)
    plt.colorbar(); plt.title("Feature correlation"); plt.grid(False)
    plt.tight_layout(); plt.savefig(rep_dir / "6_correlation.png"); plt.close()

    (rep_dir / "cleaning_report.txt").write_text("\n".join(log) + "\n")
    say(f"\nSaved arrays to {out_dir}\nSaved graphs + cleaning_report.txt to {rep_dir}")


if __name__ == "__main__":
    main()
