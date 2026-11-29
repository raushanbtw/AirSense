#!/usr/bin/env python3
"""
AirSense - Milestone 2, Day 3: spatial interpolation (IDW and Kriging).

1. Loads station AQI (series_raw.npy from Day 1) and trusted coordinates (station_coords.csv).
   Stations on exactly the same point (twin_group) are merged into one location.
2. Fits one variogram from many sampled hours (shape fitted on standardised AQI).
3. Leave-one-out test: for many sampled hours, hide each station in turn, estimate its AQI from the
   K nearest OTHER stations, and compare IDW (powers 1, 2, 3), ordinary Kriging and nearest-station.
   Reports MAE/RMSE overall, by region, by distance to the nearest station, and winter vs rest.
4. Draws an AQI map (estimate + Kriging uncertainty) for one hour and writes a grid JSON for Leaflet.

The functions `interpolate(...)` and `variogram(...)` are what the FastAPI service will import on Day 5.

Run from the ml folder:   python spatial_interp.py
Needs: numpy pandas scipy matplotlib
"""
import argparse
import json
import warnings
from pathlib import Path

import matplotlib
import numpy as np
import pandas as pd
from scipy.optimize import curve_fit

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.colors import BoundaryNorm, ListedColormap  # noqa: E402

warnings.filterwarnings("ignore", category=RuntimeWarning)
R_KM = 6371.0
CPCB_EDGES = [0, 50, 100, 200, 300, 400, 500]
CPCB_COLORS = ["#00b050", "#92d050", "#ffd600", "#ff9900", "#e53935", "#8b0000"]


# ------------------------------------------------------------------ geometry and variogram
def haversine_km(lat1, lon1, lat2, lon2):
    p1, p2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin((np.radians(lon2) - np.radians(lon1)) / 2) ** 2
    return 2 * R_KM * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


def variogram(h, nugget, sill, range_km):
    """Exponential variogram with nugget; gamma(0) = 0."""
    h = np.asarray(h, dtype=float)
    g = nugget + (sill - nugget) * (1 - np.exp(-h / range_km))
    return np.where(h <= 0, 0.0, g)


def fit_variogram(Z, lat, lon, hour_ids, max_km=400.0):
    """Fit the variogram SHAPE on per-hour standardised AQI, pooled over many hours."""
    edges = np.array([0, 3, 6, 10, 15, 25, 40, 60, 90, 130, 180, 250, 330, max_km])
    D = haversine_km(lat[:, None], lon[:, None], lat[None, :], lon[None, :])
    iu, ju = np.triu_indices(len(lat), 1)
    d = D[iu, ju]
    keep = d < max_km
    iu, ju, d = iu[keep], ju[keep], d[keep]
    b = np.digitize(d, edges) - 1
    nb = len(edges) - 1
    sums, cnt, dsum = np.zeros(nb), np.zeros(nb), np.zeros(nb)
    for h in hour_ids:
        z = Z[h]
        v = ~np.isnan(z)
        if v.sum() < 20:
            continue
        zs = (z - np.nanmean(z)) / (np.nanstd(z) + 1e-9)
        ok = v[iu] & v[ju]
        sq = 0.5 * (zs[iu[ok]] - zs[ju[ok]]) ** 2
        bb = b[ok]
        sums += np.bincount(bb, weights=sq, minlength=nb)[:nb]
        cnt += np.bincount(bb, minlength=nb)[:nb]
        dsum += np.bincount(bb, weights=d[ok], minlength=nb)[:nb]
    good = cnt > 30
    hc, gamma, c = dsum[good] / cnt[good], sums[good] / cnt[good], cnt[good]
    p, _ = curve_fit(variogram, hc, gamma, p0=[0.1, 1.0, 100.0], sigma=1 / np.sqrt(c),
                     bounds=([0.0, 0.2, 5.0], [1.0, 3.0, 1500.0]), maxfev=20000)
    return {"nugget": float(p[0]), "sill": float(p[1]), "range_km": float(p[2]),
            "bin_distance_km": hc.tolist(), "bin_semivariance": gamma.tolist(), "bin_pairs": c.astype(int).tolist()}


# ------------------------------------------------------------------ interpolation (reused by the API)
def interpolate(qlat, qlon, slat, slon, sz, k=16, vg=None, powers=(2,), exclude_self=False):
    """
    Estimate AQI at query points from stations (slat, slon, sz). All inputs are 1-D arrays; sz has no NaN.
    exclude_self=True: query i IS station i and must not use itself (leave-one-out test).
    Returns dict of arrays: 'nearest', 'idw_p<power>', 'kriging', 'krig_sd', 'nn_km'.
    """
    qlat, qlon = np.asarray(qlat, float), np.asarray(qlon, float)
    slat, slon, sz = np.asarray(slat, float), np.asarray(slon, float), np.asarray(sz, float)
    nq, ns = len(qlat), len(slat)
    D = haversine_km(qlat[:, None], qlon[:, None], slat[None, :], slon[None, :])
    if exclude_self:
        D[np.arange(nq), np.arange(nq)] = np.inf
    K = min(k, ns - (1 if exclude_self else 0))
    nbr = np.argpartition(D, K - 1, axis=1)[:, :K]
    dt = np.take_along_axis(D, nbr, 1)
    order = np.argsort(dt, axis=1)
    nbr, dt = np.take_along_axis(nbr, order, 1), np.take_along_axis(dt, order, 1)
    zN = sz[nbr]
    out = {"nn_km": dt[:, 0], "nearest": zN[:, 0]}
    for p in powers:
        w = 1.0 / np.maximum(dt, 0.1) ** p
        out[f"idw_p{p}"] = (w * zN).sum(1) / w.sum(1)
    if vg is not None:
        Dss = haversine_km(slat[:, None], slon[:, None], slat[None, :], slon[None, :])
        np.fill_diagonal(Dss, 0.0)
        dnn = Dss[nbr[:, :, None], nbr[:, None, :]]
        scale = float(np.var(sz)) + 1e-9
        gp = (vg["nugget"], vg["sill"], vg["range_km"])
        A = np.ones((nq, K + 1, K + 1))
        A[:, :K, :K] = scale * variogram(dnn, *gp)
        A[:, K, K] = 0.0
        A[:, np.arange(K), np.arange(K)] += 1e-6 * scale
        b = np.ones((nq, K + 1))
        b[:, :K] = scale * variogram(dt, *gp)
        sol = np.linalg.solve(A, b[..., None])[..., 0]
        w, mu = sol[:, :K], sol[:, K]
        out["kriging"] = (w * zN).sum(1)
        out["krig_sd"] = np.sqrt(np.clip((w * b[:, :K]).sum(1) + mu, 0, None))
    for key in list(out):
        if key not in ("nn_km", "krig_sd"):
            out[key] = np.clip(out[key], 0, 500)
    return out


# ------------------------------------------------------------------ evaluation
def summarise(df, methods):
    rows = []
    for m in methods:
        e = df[m] - df["truth"]
        rows.append({"method": m, "MAE": e.abs().mean(), "RMSE": np.sqrt((e ** 2).mean()), "bias": e.mean(), "n": len(e)})
    return pd.DataFrame(rows).set_index("method").round(2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=str(Path.home() / "CODING/Infosys/AirSense/ml"))
    ap.add_argument("--k", type=int, default=16, help="nearest stations used per estimate")
    ap.add_argument("--n-hours", type=int, default=600)
    ap.add_argument("--min-stations", type=int, default=60, help="hours with fewer valid stations are skipped")
    ap.add_argument("--powers", type=int, nargs="+", default=[1, 2, 3])
    ap.add_argument("--map-hour", default="2023-12-15 18:00")
    ap.add_argument("--bbox", type=float, nargs=4, default=[24.2, 27.6, 83.2, 88.4], metavar=("LAT0", "LAT1", "LON0", "LON1"))
    ap.add_argument("--grid-step", type=float, default=0.05)
    ap.add_argument("--max-km", type=float, default=100.0, help="map: blank out cells farther than this from any station")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    base = Path(args.base)
    prep, rep = base / "data/prepared", base / "reports/day3"
    rep.mkdir(parents=True, exist_ok=True)
    cfg = json.load(open(prep / "config.json"))
    t0 = pd.Timestamp(cfg["start_time_ist"])
    raw = np.load(prep / "series_raw.npy", mmap_mode="r")  # [station, hour, feature]; aqi = feature 0
    coords = pd.read_csv(prep / "station_coords.csv")

    # ---- merge twin stations into one location
    locs = []
    for _, g in coords.groupby("twin_group", sort=True):
        r = g.iloc[0]
        series = np.nanmean(np.stack([np.asarray(raw[int(i), :, 0], dtype=float) for i in g["index"]]), axis=0)
        locs.append({"name": r["station_name"], "city": r["city_name"], "state": r["state_name"],
                     "lat": r["latitude"], "lon": r["longitude"], "is_patna": bool(g["is_patna"].any()), "series": series})
    L = len(locs)
    lat = np.array([x["lat"] for x in locs]); lon = np.array([x["lon"] for x in locs])
    Z = np.stack([x["series"] for x in locs], axis=1)  # [hour, location]
    state = np.array([x["state"] for x in locs]); city = np.array([x["city"] for x in locs])
    is_patna = np.array([x["is_patna"] for x in locs])
    print(f"Locations after merging twins: {L} (from {len(coords)} stations)")

    # ---- choose hours
    rng = np.random.default_rng(args.seed)
    nvalid = (~np.isnan(Z)).sum(1)
    eligible = np.flatnonzero(nvalid >= args.min_stations)
    hours = np.sort(rng.choice(eligible, size=min(args.n_hours, len(eligible)), replace=False))
    print(f"Hours with >= {args.min_stations} stations: {len(eligible):,} | sampled for the test: {len(hours)}")

    # ---- variogram
    vg = fit_variogram(Z, lat, lon, hours[: min(250, len(hours))])
    json.dump(vg, open(rep / "variogram.json", "w"), indent=2)
    print(f"Variogram (standardised): nugget {vg['nugget']:.2f}, sill {vg['sill']:.2f}, range {vg['range_km']:.0f} km")

    # ---- leave-one-out over the sampled hours
    parts = []
    for n_done, h in enumerate(hours, 1):
        v = ~np.isnan(Z[h])
        ids = np.flatnonzero(v)
        est = interpolate(lat[v], lon[v], lat[v], lon[v], Z[h, v], k=args.k, vg=vg, powers=args.powers, exclude_self=True)
        d = pd.DataFrame({"hour_idx": h, "loc": ids, "truth": Z[h, v], **est})
        parts.append(d)
        if n_done % 100 == 0:
            print(f"  leave-one-out: {n_done}/{len(hours)} hours")
    df = pd.concat(parts, ignore_index=True)
    df["state"], df["city"], df["is_patna"] = state[df["loc"]], city[df["loc"]], is_patna[df["loc"]]
    ts = t0 + pd.to_timedelta(df["hour_idx"], unit="h")
    df["winter"] = ts.dt.month.isin([11, 12, 1, 2])
    methods = ["nearest"] + [f"idw_p{p}" for p in args.powers] + ["kriging"]

    def show(title, sub):
        print(f"\n=== {title} (n = {len(sub):,}; mean true AQI {sub['truth'].mean():.0f}) ===")
        print(summarise(sub, methods).to_string())

    show("ALL stations, all sampled hours", df)
    show("WINTER (Nov-Feb)", df[df["winter"]])
    show("Outside winter", df[~df["winter"]])
    show("BIHAR stations", df[df["state"].str.lower() == "bihar"])
    if df["is_patna"].any():
        show("PATNA stations", df[df["is_patna"]])
    df["nn_bucket"] = pd.cut(df["nn_km"], [0, 10, 25, 50, 100, 1e9], labels=["<10 km", "10-25", "25-50", "50-100", ">100 km"])
    print("\n=== RMSE by distance to the nearest OTHER station ===")
    bucket = pd.DataFrame({m: df.groupby("nn_bucket", observed=True).apply(lambda g, m=m: np.sqrt(((g[m] - g["truth"]) ** 2).mean()), include_groups=False) for m in methods})
    bucket["n"] = df.groupby("nn_bucket", observed=True).size()
    print(bucket.round(1).to_string())

    summarise(df, methods).to_csv(rep / "loo_summary_all.csv")
    summarise(df[df["winter"]], methods).to_csv(rep / "loo_summary_winter.csv")
    bucket.round(2).to_csv(rep / "loo_rmse_by_distance.csv")
    best = summarise(df, methods)["RMSE"].idxmin()
    print(f"\nLowest overall RMSE: {best}")

    # ---- plots
    plt.rcParams.update({"figure.dpi": 110, "axes.grid": True, "grid.alpha": 0.3})
    plt.figure(figsize=(6.5, 4))
    plt.scatter(vg["bin_distance_km"], vg["bin_semivariance"], label="observed (standardised)")
    hh = np.linspace(0.1, max(vg["bin_distance_km"]), 200)
    plt.plot(hh, variogram(hh, vg["nugget"], vg["sill"], vg["range_km"]), color="red", label="fitted exponential")
    plt.xlabel("distance (km)"); plt.ylabel("semivariance"); plt.title("Variogram"); plt.legend()
    plt.tight_layout(); plt.savefig(rep / "1_variogram.png"); plt.close()

    s = summarise(df, methods)
    x = np.arange(len(methods))
    plt.figure(figsize=(7.5, 4))
    plt.bar(x - 0.2, s["MAE"], 0.4, label="MAE"); plt.bar(x + 0.2, s["RMSE"], 0.4, label="RMSE")
    plt.xticks(x, methods); plt.ylabel("AQI units"); plt.title("Leave-one-out error by method"); plt.legend()
    plt.tight_layout(); plt.savefig(rep / "2_method_comparison.png"); plt.close()

    plt.figure(figsize=(7.5, 4))
    for m in methods:
        plt.plot(bucket.index.astype(str), bucket[m], marker="o", label=m)
    plt.xlabel("distance to nearest other station"); plt.ylabel("RMSE (AQI)"); plt.title("Error grows with distance from a station"); plt.legend(fontsize=8)
    plt.tight_layout(); plt.savefig(rep / "3_error_vs_distance.png"); plt.close()

    # ---- map
    mh = int((pd.Timestamp(args.map_hour) - t0) / pd.Timedelta(hours=1))
    if 0 <= mh < Z.shape[0] and (~np.isnan(Z[mh])).sum() >= 10:
        v = ~np.isnan(Z[mh])
        la0, la1, lo0, lo1 = args.bbox
        glat = np.arange(la0, la1 + 1e-9, args.grid_step); glon = np.arange(lo0, lo1 + 1e-9, args.grid_step)
        GLat, GLon = np.meshgrid(glat, glon, indexing="ij")
        est = interpolate(GLat.ravel(), GLon.ravel(), lat[v], lon[v], Z[mh, v], k=args.k, vg=vg, powers=[2])
        method = "kriging" if best == "kriging" else best
        aqi = est[method].reshape(GLat.shape).copy()
        sd = est["krig_sd"].reshape(GLat.shape).copy()
        far = est["nn_km"].reshape(GLat.shape) > args.max_km
        aqi[far], sd[far] = np.nan, np.nan
        fig, ax = plt.subplots(1, 2, figsize=(13, 5.2))
        cmap, norm = ListedColormap(CPCB_COLORS), BoundaryNorm(CPCB_EDGES, len(CPCB_COLORS))
        m1 = ax[0].pcolormesh(glon, glat, aqi, cmap=cmap, norm=norm, shading="auto")
        inb = v & (lat >= la0) & (lat <= la1) & (lon >= lo0) & (lon <= lo1)
        ax[0].scatter(lon[inb], lat[inb], c=Z[mh, inb], cmap=cmap, norm=norm, edgecolors="black", s=45, zorder=3)
        pm = inb & is_patna
        if pm.any():
            ax[0].scatter(lon[pm], lat[pm], marker="*", s=160, facecolors="none", edgecolors="blue", zorder=4, label="Patna stations")
            ax[0].legend(loc="lower right")
        fig.colorbar(m1, ax=ax[0], label="AQI", ticks=CPCB_EDGES)
        ax[0].set_title(f"Estimated AQI ({method}), {args.map_hour} IST\ncells > {args.max_km:.0f} km from a station are blank")
        m2 = ax[1].pcolormesh(glon, glat, sd, cmap="viridis", shading="auto")
        ax[1].scatter(lon[inb], lat[inb], c="white", edgecolors="black", s=25, zorder=3)
        fig.colorbar(m2, ax=ax[1], label="kriging uncertainty (AQI units)")
        ax[1].set_title("Uncertainty: higher = farther from stations")
        for a in ax:
            a.set_xlabel("longitude"); a.set_ylabel("latitude"); a.set_aspect(1 / np.cos(np.radians((la0 + la1) / 2)))
        plt.tight_layout(); plt.savefig(rep / "4_aqi_map.png"); plt.close()
        grid = {"hour_ist": args.map_hour, "method": method, "lat0": la0, "lon0": lo0, "step": args.grid_step,
                "rows": len(glat), "cols": len(glon), "aqi": [None if np.isnan(x) else int(round(x)) for x in aqi.ravel()]}
        json.dump(grid, open(rep / "aqi_grid.json", "w"))
        print(f"\nMap saved: {rep / '4_aqi_map.png'}  (grid for Leaflet: aqi_grid.json)")
    else:
        print(f"\nMap hour {args.map_hour} has too few stations or is outside the data; pick another with --map-hour")
    print(f"All Day 3 outputs are in {rep}")


if __name__ == "__main__":
    main()
