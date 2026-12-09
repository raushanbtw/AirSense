"""Travel-route pollution estimator: alternative routes -> segments -> AQI per segment -> exposure -> recommendation."""
import numpy as np
import requests

import health
from spatial_interp import haversine_km, interpolate

OSRM_URL = "https://router.project-osrm.org/route/v1/driving"


def fetch_routes(src, dst, provider="osrm", max_routes=3, timeout=20):
    """src, dst = (lat, lon). Returns [{'distance_km','duration_min','coords':[(lat,lon),...]}], fastest first."""
    if provider != "osrm":
        raise NotImplementedError("Only OSRM is wired in; add Google Directions here later (same return format).")
    url = f"{OSRM_URL}/{src[1]},{src[0]};{dst[1]},{dst[0]}"
    r = requests.get(url, params={"alternatives": max_routes, "overview": "full", "geometries": "geojson", "steps": "false"}, timeout=timeout)
    r.raise_for_status()
    data = r.json()
    if data.get("code") != "Ok" or not data.get("routes"):
        raise RuntimeError(f"routing failed: {data.get('code')} {data.get('message', '')}")
    routes = [{"distance_km": rt["distance"] / 1000, "duration_min": rt["duration"] / 60,
               "coords": [(c[1], c[0]) for c in rt["geometry"]["coordinates"]]} for rt in data["routes"][:max_routes]]
    return sorted(routes, key=lambda x: x["duration_min"])


def segment(coords, seg_km=1.0):
    """Cut a polyline into ~seg_km pieces. Returns mid-point lat, lon and each piece's length in km."""
    p = np.asarray(coords, dtype=float)
    d = haversine_km(p[:-1, 0], p[:-1, 1], p[1:, 0], p[1:, 1])
    cum = np.concatenate([[0.0], np.cumsum(d)])
    total = float(cum[-1])
    n = max(1, int(np.ceil(total / seg_km)))
    edges = np.linspace(0, total, n + 1)
    mids = (edges[:-1] + edges[1:]) / 2
    return np.interp(mids, cum, p[:, 0]), np.interp(mids, cum, p[:, 1]), np.diff(edges)


def estimate_route(route, slat, slon, sz, vg, k=16):
    seg_km = max(1.0, route["distance_km"] / 150)  # at most ~150 segments per route
    mlat, mlon, length = segment(route["coords"], seg_km)
    e = interpolate(mlat, mlon, slat, slon, sz, k=k, vg=vg, powers=[2])
    aqi = e["kriging"]
    minutes = route["duration_min"] * length / max(length.sum(), 1e-9)
    exposure = float((aqi * minutes).sum())
    return {
        "distance_km": round(route["distance_km"], 1), "duration_min": round(route["duration_min"], 1),
        "mean_aqi": round(float((aqi * minutes).sum() / minutes.sum())), "max_aqi": int(round(float(aqi.max()))),
        "exposure_aqi_minutes": round(exposure), "minutes_in_poor_or_worse": round(float(minutes[aqi > 200].sum()), 1),
        "uncertainty_sd": round(float(e["krig_sd"].mean()), 1), "farthest_segment_from_station_km": round(float(e["nn_km"].max()), 1),
        "category_of_mean": health.classify(float((aqi * minutes).sum() / minutes.sum()))["category"],
        "path": [[round(float(a), 5), round(float(b), 5), int(round(float(c)))] for a, b, c in zip(mlat, mlon, aqi)],
    }


def compare_routes(routes, slat, slon, sz, vg, min_gain=0.05):
    res = [estimate_route(r, slat, slon, sz, vg) for r in routes]
    fastest = int(np.argmin([r["duration_min"] for r in res]))
    best = int(np.argmin([r["exposure_aqi_minutes"] for r in res]))
    for i, r in enumerate(res):
        r["route_id"] = i
        r["extra_minutes_vs_fastest"] = round(r["duration_min"] - res[fastest]["duration_min"], 1)
        r["exposure_vs_fastest_pct"] = round(100 * (r["exposure_aqi_minutes"] / max(res[fastest]["exposure_aqi_minutes"], 1) - 1), 1)
    gain = 1 - res[best]["exposure_aqi_minutes"] / max(res[fastest]["exposure_aqi_minutes"], 1)
    if best == fastest:
        rec, why = fastest, "The fastest route also has the lowest estimated exposure."
    elif gain < min_gain:
        rec, why = fastest, f"Estimated exposure differs by only {gain:.0%}; take the fastest route."
    else:
        rec = best
        why = (f"Route {best} lowers estimated exposure by {gain:.0%} for {res[best]['extra_minutes_vs_fastest']:+.0f} min "
               f"compared with the fastest route.")
    return {"recommended_route": rec, "fastest_route": fastest, "reason": why, "routes": res,
            "note": "Exposure = AQI x minutes along the route, from interpolated station readings. It is an estimate, not a measurement."}
