"""Tests for the live provider using mocked OpenAQ / Open-Meteo responses shaped like the real API output.  pytest -q test_live.py"""
import json
import time

import numpy as np
import pandas as pd
import pytest

import cpcb
from forecaster import Forecaster, InsufficientData
from providers import LiveProvider

NOW = pd.Timestamp("2026-11-30 15:20")  # IST
FEATS = ["aqi", "pm25_avg", "pm10_avg", "no2_avg", "temperature", "humidity", "wind_speed"]


class Resp:
    def __init__(self, data, status=200, headers=None):
        self._d, self.status_code, self.headers = data, status, headers or {}

    def json(self):
        return self._d

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(self.status_code)


class FakeHttp:
    """Patna-like area: 4 stations, PM2.5 constant 60, PM10 constant 80, NO2 constant 20, plus a ppb duplicate sensor."""

    def __init__(self, n_stations=4, first_429=False, missing_last_hours=0, gap=None):
        self.calls, self.first_429, self.missing_last, self.gap = [], first_429, missing_last_hours, gap
        self.stations = [{"id": 100 + i, "name": f"Station {i}, Patna - BSPCB", "isMobile": False,
                          "coordinates": {"latitude": 25.60 + 0.03 * i, "longitude": 85.10 + 0.03 * i},
                          "sensors": [{"id": 1000 + 10 * i + k, "parameter": {"name": nm, "units": u}} for k, (nm, u) in enumerate(
                              [("pm25", "µg/m³"), ("pm10", "µg/m³"), ("no2", "µg/m³"), ("no2", "ppb"), ("temperature", "c")])]}
                         for i in range(n_stations)]

    def get(self, url, headers=None, params=None, timeout=None):
        self.calls.append(url)
        if self.first_429 and len(self.calls) == 1:
            return Resp({}, 429, {"x-ratelimit-reset": "0"})
        if url.endswith("/locations"):
            return Resp({"results": self.stations})
        if "/sensors/" in url:
            sid = int(url.split("/sensors/")[1].split("/")[0])
            kind = {0: 60.0, 1: 80.0, 2: 20.0}.get(sid % 10)
            if kind is None:
                return Resp({"results": []})
            frm = pd.Timestamp(params["datetime_from"]).tz_localize(None)
            to = pd.Timestamp(params["datetime_to"]).tz_localize(None)
            rows, t = [], frm
            while t < to:
                local = t + pd.Timedelta(hours=5, minutes=30)
                in_gap = self.gap and NOW.floor("h") - pd.Timedelta(hours=self.gap[0]) <= local <= NOW.floor("h") - pd.Timedelta(hours=self.gap[1])
                if not in_gap and not (self.missing_last and local >= NOW.floor("h") - pd.Timedelta(hours=self.missing_last - 1)):
                    rows.append({"value": kind, "period": {"datetimeFrom": {"utc": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
                                                                           "local": local.strftime("%Y-%m-%dT%H:%M:%S") + "+05:30"}}})
                t += pd.Timedelta(hours=1)
            return Resp({"results": rows})
        if "open-meteo" in url:
            times = pd.date_range(NOW.floor("h") - pd.Timedelta(hours=120), NOW.floor("h") + pd.Timedelta(hours=23), freq="h")
            return Resp({"hourly": {"time": [t.strftime("%Y-%m-%dT%H:%M") for t in times], "temperature_2m": [20.0] * len(times),
                                    "relative_humidity_2m": [55.0] * len(times), "wind_speed_10m": [1.5] * len(times)}})
        raise AssertionError(url)


def provider(http, **kw):
    return LiveProvider(features=FEATS, api_key="test", http=http, now_fn=lambda: NOW, **kw)


def test_cpcb_matches_training_data_subindices():
    """Sample row from the training data: concentrations -> the sub-indices stored next to them."""
    for pol, conc, expected in (("pm25", 21.229167, 35), ("pm10", 192.25, 162), ("no2", 26.195417, 33), ("so2", 8.499167, 11),
                                ("co", 1.515714, 76), ("o3", 12.3325, 12), ("nh3", 3.14958, 1)):
        assert abs(float(cpcb.subindex(pol, conc)) - expected) <= 1, pol
    assert float(cpcb.subindex("pm25", 9999)) == 500 and np.isnan(cpcb.subindex("pm25", np.nan))


def test_window_near_builds_model_inputs(monkeypatch):
    http = FakeHttp()
    p = provider(http)
    end = p.latest_time()
    assert end == pd.Timestamp("2026-11-30 14:00")
    arr, times, meta = p.window_near(25.6, 85.1, end, 72)
    assert arr.shape == (4, 72, 7) and len(times) == 72 and times[-1] == end and list(meta.columns[:2]) == ["lat", "lon"]
    assert abs(arr[0, -1, 1] - 60) < 1e-3 and abs(arr[0, -1, 2] - 80) < 1e-3  # 24 h rolling means
    assert np.isnan(arr[0, :, 3]).all()  # NO2 is not fetched by default
    assert abs(arr[0, -1, 0] - 100) <= 1  # PM2.5 = 60 -> sub-index 100 is the highest
    assert np.isnan(arr[0, :, 4:]).all()  # weather is added later at the searched point
    assert not any("ppb" in str(c) for c in http.calls)


def test_no2_can_be_requested():
    p = provider(FakeHttp(), params=("pm25", "pm10", "no2"))
    arr, _, _ = p.window_near(25.6, 85.1, p.latest_time(), 72)
    assert abs(arr[0, -1, 3] - 20) < 1e-3


def test_cache_prevents_repeat_calls():
    http = FakeHttp()
    p = provider(http)
    end = p.latest_time()
    p.window_near(25.6, 85.1, end, 72)
    n = len(http.calls)
    p.window_near(25.6, 85.1, end, 72)
    assert len(http.calls) == n


def test_rate_limit_retry(monkeypatch):
    monkeypatch.setattr(time, "sleep", lambda s: None)
    http = FakeHttp(first_429=True)
    arr, _, _ = provider(http).window_near(25.6, 85.1, NOW.floor("h") - pd.Timedelta(hours=1), 24)
    assert arr.shape[0] == 4


def test_no_stations_is_reported():
    http = FakeHttp(n_stations=0)
    with pytest.raises(InsufficientData):
        provider(http).window_near(25.6, 85.1, NOW.floor("h") - pd.Timedelta(hours=1), 24)


@pytest.fixture()
def fc(tmp_path):
    (tmp_path / "reports/day3").mkdir(parents=True)
    json.dump({"nugget": 0.25, "sill": 0.88, "range_km": 45.0}, open(tmp_path / "reports/day3/variogram.json", "w"))
    bundle = {"version": "t", "card": {"window": 72, "horizon": 24, "test_mae_seen": 15.1},
              "scaler": {"features": FEATS, "mean": [130, 55, 110, 25, 25, 60, 1.4], "std": [40, 40, 60, 15, 8, 20, 1]},
              "predict_fn": lambda x: np.full(24, x[0, -1, 0], dtype=np.float32)}
    return tmp_path, bundle


def test_live_forecast_end_to_end(fc):
    base, bundle = fc
    f = Forecaster(base, provider(FakeHttp()), bundle)
    r = f.forecast(25.64, 85.14)
    assert r["issued_at"].startswith("2026-11-30T14:00") and len(r["forecast"]) == 24
    assert r["data_quality"]["data_source"] == "live" and abs(r["current_aqi_estimate"] - 100) <= 2
    est = f.estimate_now(25.64, 85.14)
    assert est["estimated_aqi"] >= 90
    x, X, *_ = f.build_input(25.64, 85.14, pd.Timestamp("2026-11-30 14:00"))
    assert np.allclose(X[:, 4], 20.0) and np.allclose(X[:, 5], 55.0) and np.allclose(X[:, 6], 1.5)  # Open-Meteo weather filled in


def test_live_data_lag_is_handled(fc):
    base, bundle = fc
    short = Forecaster(base, provider(FakeHttp(missing_last_hours=2)), bundle).forecast(25.64, 85.14)  # 24 h average absorbs a short lag
    assert len(short["forecast"]) == 24 and abs(short["current_aqi_estimate"] - 100) <= 2
    long = Forecaster(base, provider(FakeHttp(missing_last_hours=15)), bundle).forecast(25.64, 85.14)  # long lag: last value carried forward
    assert long["data_quality"]["input_hours_extrapolated"] >= 1 and len(long["forecast"]) == 24


def test_long_outage_inside_the_window_is_bridged(fc):
    """Real OpenAQ pattern: all stations miss about 30 hours in the middle. The forecast still works, with lower confidence."""
    base, bundle = fc
    r = Forecaster(base, provider(FakeHttp(gap=(60, 30))), bundle).forecast(25.64, 85.14)
    assert len(r["forecast"]) == 24 and r["data_quality"]["input_hours_missing_pct"] > 20 and r["data_quality"]["confidence"] == "low"
    assert abs(r["current_aqi_estimate"] - 100) <= 2 and "caveat" in r["expected_error"]


def test_mostly_missing_is_refused(fc):
    base, bundle = fc
    with pytest.raises(InsufficientData):
        Forecaster(base, provider(FakeHttp(gap=(90, 6))), bundle).forecast(25.64, 85.14)


def test_route_snapshot_live(fc):
    base, bundle = fc
    f = Forecaster(base, provider(FakeHttp()), bundle)
    la, lo, z, end = f.snapshot_for_route((25.6, 85.1), (25.7, 85.2))
    assert len(z) >= 3 and np.all(z > 0)
