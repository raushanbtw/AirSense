"""Travel-route pollution estimator: alternative routes -> segments -> AQI per segment -> exposure -> recommendation."""
import numpy as np
import requests

import health
from spatial_interp import haversine_km, interpolate

OSRM_URL = "https://router.project-osrm.org/route/v1/driving"


def _osrm(points, alternatives=False, timeout=20):
    """points = [(lat, lon), ...]. Returns a list of {'distance_km','duration_min','coords'}; [] on failure."""
    path = ";".join(f"{lon},{lat}" for lat, lon in points)
    params = {"overview": "full", "geometries": "geojson", "steps": "false"}
    if alternatives:
        params["alternatives"] = 3
    try:
        r = requests.get(f"{OSRM_URL}/{path}", params=params, timeout=timeout)
        r.raise_for_status()
        data = r.json()
    except (requests.RequestException, ValueError):
        return []
    if data.get("code") != "Ok":
        return []
    return [{"distance_km": rt["distance"] / 1000, "duration_min": rt["duration"] / 60,
             "coords": [(c[1], c[0]) for c in rt["geometry"]["coordinates"]]} for rt in data.get("routes", [])]


def _via_points(src, dst, frac=0.18):
    """Two points beside the middle of the straight line (left and right), to force a different road."""
    mlat, mlon = (src[0] + dst[0]) / 2, (src[1] + dst[1]) / 2
    dlat, dlon = dst[0] - src[0], dst[1] - src[1]
    return [(mlat + s * (-dlon) * frac, mlon + s * dlat * frac) for s in (1, -1)]


def _is_duplicate(a, b):
    """True when two routes are practically the same road."""
    if abs(a["distance_km"] - b["distance_km"]) > max(0.5, 0.02 * a["distance_km"]):
        return False
    if abs(a["duration_min"] - b["duration_min"]) > max(1.0, 0.03 * a["duration_min"]):
        return False
    return True


def fetch_routes(src, dst, provider="osrm", max_routes=3, timeout=12, max_detour=1.6):
    """src, dst = (lat, lon). Returns [{'distance_km','duration_min','coords'}], fastest first.
    The direct request and two side-point requests run in parallel."""
    from concurrent.futures import ThreadPoolExecutor

    if provider != "osrm":
        raise NotImplementedError("Only OSRM is wired in; add Google Directions here later (same return format).")

    jobs = [([src, dst], True)] + [([src, v, dst], False) for v in _via_points(src, dst)]
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(lambda j: _osrm(j[0], alternatives=j[1], timeout=timeout), jobs))

    candidates = [rt for res in results for rt in res]
    if not candidates:
        raise RuntimeError("routing failed: no route found between the two points")

    candidates.sort(key=lambda x: x["duration_min"])
    fastest = candidates[0]["duration_min"]

    kept = []
    for rt in candidates:
        if rt["duration_min"] > fastest * max_detour:
            continue
        if any(_is_duplicate(rt, k) for k in kept):
            continue
        kept.append(rt)
        if len(kept) == max_routes:
            break
    return kept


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
