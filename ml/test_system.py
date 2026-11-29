"""System tests.  Run from the ml folder:   pytest -q test_system.py
Uses small synthetic data and a stand-in model, so it needs no GPU and no real files."""
import json

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

import api
import health
import registry
from forecaster import Forecaster
from providers import DatasetProvider
from route_estimator import compare_routes, segment
from spatial_interp import fit_variogram, interpolate

FEATS = ["aqi", "pm25_avg", "pm10_avg", "no2_avg", "temperature", "humidity", "wind_speed"]


@pytest.fixture(scope="module")
def world(tmp_path_factory):
    base = tmp_path_factory.mktemp("ml")
    rng = np.random.default_rng(0)
    S, T = 60, 1800
    lat, lon = rng.uniform(24, 27.5, S), rng.uniform(83, 88, S)
    t = np.arange(T)
    X = np.full((S, T, 7), np.nan, np.float32)
    for s in range(S):
        field = 60 * np.exp(-((lon[s] - 85.1) ** 2 + (lat[s] - 25.6) ** 2) / 2)  # hot spot near Patna
        X[s, :, 0] = np.clip(120 + field + 30 * np.sin(t / 40) + rng.normal(0, 4, T), 5, 500)
        for f in range(1, 7):
            X[s, :, f] = 30 + f + rng.normal(0, 1, T)
        X[s, rng.random(T) < 0.05, 0] = np.nan
    prep = base / "data/prepared"; prep.mkdir(parents=True)
    np.save(prep / "series_raw.npy", X)
    json.dump({"start_time_ist": "2024-01-01 00:00:00", "val_end_idx": 900}, open(prep / "config.json", "w"))
    pd.DataFrame({"index": range(S), "station_id": [f"s{i}" for i in range(S)], "station_name": [f"St {i}" for i in range(S)],
                  "city_name": "X", "state_name": "Bihar", "latitude": lat, "longitude": lon, "twin_group": range(S),
                  "group": ["holdout" if i % 6 == 0 else "seen" for i in range(S)], "is_patna": False}).to_csv(prep / "station_coords.csv", index=False)
    (base / "reports/day3").mkdir(parents=True)
    Z = X[:, :, 0].T.copy()
    vg = fit_variogram(Z, lat, lon, np.arange(0, 1800, 20))
    json.dump(vg, open(base / "reports/day3/variogram.json", "w"))
    bundle = {"version": "test1", "card": {"window": 72, "horizon": 24},
              "scaler": {"features": FEATS, "mean": [130, 31, 32, 33, 34, 35, 36], "std": [40, 1, 1, 1, 1, 1, 1]},
              "predict_fn": lambda x: np.full(24, x[0, -1, 0], dtype=np.float32)}  # persistence stand-in for the neural network
    prov = DatasetProvider(base)
    return {"base": base, "fc": Forecaster(base, prov, bundle), "vg": vg, "lat": lat, "lon": lon}


def test_health_bands():
    assert [health.classify(a)["category"] for a in (0, 50, 51, 100, 200, 201, 300, 400, 401, 700)] == \
        ["Good", "Good", "Satisfactory", "Satisfactory", "Moderate", "Poor", "Poor", "Very Poor", "Severe", "Severe"]
    assert health.advisory(150, {"asthma": True})["adjusted_for_profile"] is True
    assert health.advisory(150)["adjusted_for_profile"] is False
    with pytest.raises(ValueError):
        health.classify(float("nan"))


def test_interpolation_basics(world):
    lat, lon = world["lat"], world["lon"]
    z = 100 + 10 * (lat - lat.mean())
    e = interpolate(lat, lon, lat, lon, z, k=12, vg=world["vg"], powers=[1, 2], exclude_self=True)
    assert np.all(np.isfinite(e["kriging"])) and e["nn_km"].min() > 0
    assert np.sqrt(np.mean((e["kriging"] - z) ** 2)) < np.sqrt(np.mean((e["nearest"] - z) ** 2)) * 1.2  # smooth field: no worse than nearest


def test_segmenting():
    lat, lon, ln = segment([(25.0, 85.0), (25.0, 85.5), (25.3, 85.5)], 2.0)
    assert abs(ln.sum() - (50.3 + 33.4)) < 3 and len(lat) == len(ln) and ln.max() <= 2.1


def test_route_comparison_prefers_cleaner_route(world):
    slat, slon = np.array([25.0, 25.0, 26.0, 26.0]), np.array([85.0, 86.0, 85.0, 86.0])
    sz = np.array([300.0, 300.0, 60.0, 60.0])  # dirty south, clean north
    south = {"distance_km": 100, "duration_min": 100, "coords": [(25.0, 85.0), (25.0, 86.0)]}
    north = {"distance_km": 110, "duration_min": 115, "coords": [(26.0, 85.0), (26.0, 86.0)]}
    r = compare_routes([south, north], slat, slon, sz, world["vg"])
    assert r["fastest_route"] == 0 and r["recommended_route"] == 1 and r["routes"][1]["exposure_vs_fastest_pct"] < 0
    same = compare_routes([south, dict(south, duration_min=101)], slat, slon, sz, world["vg"])
    assert same["recommended_route"] == same["fastest_route"]


def test_forecast_pipeline(world):
    fc = world["fc"]
    r = fc.forecast(25.6, 85.1, profile={"child": True})
    assert len(r["forecast"]) == 24 and r["forecast"][0]["hours_ahead"] == 1 and all(0 <= h["aqi"] <= 500 for h in r["forecast"])
    assert r["summary"]["health"]["category"] in [b[1] for b in health.BANDS] and r["data_quality"]["confidence"] in ("high", "medium", "low")
    est = fc.estimate_now(25.6, 85.1)
    assert abs(est["estimated_aqi"] - r["current_aqi_estimate"]) < 40


def test_snaps_to_station_when_one_is_there(world):
    fc = world["fc"]
    on = fc.forecast(float(world["lat"][3]), float(world["lon"][3]))
    away = fc.forecast(float(world["lat"][3]) + 0.3, float(world["lon"][3]) + 0.3)
    assert on["data_quality"]["input_source"] == "station" and away["data_quality"]["input_source"] == "interpolated"


def test_expected_error_reported(world):
    base = world["base"]
    (base / "reports/day5").mkdir(parents=True, exist_ok=True)
    json.dump({"model": {"MAE": 40.0}, "error_by_distance_to_nearest_other_station": {"5-15 km": {"model_MAE": 33.3}}}, open(base / "reports/day5/backtest.json", "w"))
    r = world["fc"].forecast(float(world["lat"][3]) + 0.3, float(world["lon"][3]) + 0.3)
    assert r["expected_error"]["mae"] is not None and "basis" in r["expected_error"]


def test_backtest_runs(world):
    import backtest
    out = backtest.run(world["fc"], world["base"], n=15)
    assert out["cases"] >= 10 and out["model"]["MAE"] > 0


def test_registry(tmp_path):
    for v, rmse in (("a", 30.0), ("b", 28.0)):
        d = tmp_path / "models" / v; d.mkdir(parents=True)
        (d / "best.pt").write_bytes(b"x"); json.dump({"trained_at": "now", "best_model": "gru", "test_rmse_seen": rmse, "test_mae_seen": 1}, open(d / "model_card.json", "w"))
    assert registry.current_version(tmp_path) == "b"
    registry.promote("a", tmp_path)
    assert registry.current_version(tmp_path) == "a" and (tmp_path / "models/registry_log.jsonl").exists()
    with pytest.raises(FileNotFoundError):
        registry.promote("zzz", tmp_path)


def test_api(world, monkeypatch):
    fake_routes = lambda s, d, max_routes=3: [{"distance_km": 50, "duration_min": 60, "coords": [s, d]},
                                              {"distance_km": 60, "duration_min": 70, "coords": [s, (26.5, 84.0), d]}]
    app = api.create_app(world["fc"], route_fetcher=fake_routes, base=world["base"], model_loader=lambda v, b: world["fc"].bundle)
    c = TestClient(app)
    assert c.get("/health").json()["status"] == "ok"
    f = c.get("/api/v1/forecast", params={"lat": 25.6, "lon": 85.1, "asthma": True}).json()
    assert len(f["forecast"]) == 24 and f["model_version"] == "test1"
    assert c.get("/api/v1/forecast", params={"lat": 51, "lon": 85}).status_code == 422
    assert c.get("/api/v1/forecast", params={"lat": 25.6, "lon": 85.1, "at": "2020-01-01 00:00"}).status_code == 400
    assert c.get("/api/v1/aqi/estimate", params={"lat": 25.6, "lon": 85.1}).json()["category"]
    assert c.get("/api/v1/health-impact", params={"aqi": 320, "child": True}).json()["category"] == "Very Poor"
    r = c.post("/api/v1/routes/compare", json={"source": {"lat": 25.0, "lon": 84.0}, "destination": {"lat": 26.0, "lon": 86.0}}).json()
    assert len(r["routes"]) == 2 and r["recommended_route"] in (0, 1)
    assert c.post("/api/v1/routes/compare", json={"source": {"lat": 5, "lon": 84.0}, "destination": {"lat": 26.0, "lon": 86.0}}).status_code == 422
    assert c.post("/api/v1/models/promote", json={"version": "x"}).status_code == 403
