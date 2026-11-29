"""
AirSense AI service (FastAPI).  Run from the ml folder:   uvicorn api:app --host 0.0.0.0 --port 8000
Environment: AIRSENSE_BASE (default ~/CODING/Infosys/AirSense/ml), AIRSENSE_PROVIDER=dataset|live,
             AIRSENSE_ADMIN_TOKEN (needed for POST /api/v1/models/promote)
"""
import os
from pathlib import Path
from typing import Optional

import requests
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

import health
import registry
from forecaster import Forecaster, InsufficientData
from providers import DatasetProvider, LiveProvider
from route_estimator import compare_routes, fetch_routes

BASE = Path(os.environ.get("AIRSENSE_BASE", registry.DEFAULT_BASE))


class Point(BaseModel):
    lat: float = Field(ge=6, le=38)
    lon: float = Field(ge=68, le=98)


class RouteRequest(BaseModel):
    source: Point
    destination: Point
    max_routes: int = Field(3, ge=1, le=3)


class PromoteRequest(BaseModel):
    version: str


def build_forecaster(base=BASE):
    provider = LiveProvider() if os.environ.get("AIRSENSE_PROVIDER", "dataset") == "live" else DatasetProvider(base)
    return Forecaster(base, provider, registry.load(base=base))


def create_app(forecaster=None, route_fetcher=fetch_routes, base=BASE, model_loader=registry.load):
    app = FastAPI(title="AirSense AI service", version="1.0")
    holder = {"fc": forecaster}

    def fc():
        if holder["fc"] is None:
            holder["fc"] = build_forecaster(base)
        return holder["fc"]

    def guarded(fn):
        try:
            return fn()
        except InsufficientData as e:
            raise HTTPException(503, str(e))
        except ValueError as e:
            raise HTTPException(400, str(e))

    @app.get("/", include_in_schema=False)
    def root():
        return RedirectResponse("/docs")

    @app.get("/health")
    def status():
        return {"status": "ok", "model_version": fc().bundle["version"]}

    @app.get("/api/v1/aqi/estimate")
    def estimate(lat: float = Query(..., ge=6, le=38), lon: float = Query(..., ge=68, le=98), at: Optional[str] = None):
        return guarded(lambda: fc().estimate_now(lat, lon, at))

    @app.get("/api/v1/forecast")
    def forecast(lat: float = Query(..., ge=6, le=38), lon: float = Query(..., ge=68, le=98), at: Optional[str] = None,
                 asthma: bool = False, heart_disease: bool = False, elderly: bool = False, child: bool = False, pregnant: bool = False):
        prof = {"asthma": asthma, "heart_disease": heart_disease, "elderly": elderly, "child": child, "pregnant": pregnant}
        return guarded(lambda: fc().forecast(lat, lon, at, prof))

    @app.get("/api/v1/health-impact")
    def health_impact(aqi: float = Query(..., ge=0, le=1000), asthma: bool = False, heart_disease: bool = False,
                      elderly: bool = False, child: bool = False, pregnant: bool = False):
        return health.advisory(aqi, {"asthma": asthma, "heart_disease": heart_disease, "elderly": elderly, "child": child, "pregnant": pregnant})

    @app.post("/api/v1/routes/compare")
    def routes(req: RouteRequest):
        def run():
            slat, slon, z, end = fc().snapshot()
            if len(z) < 3:
                raise InsufficientData("fewer than 3 stations report data right now")
            try:
                rts = route_fetcher((req.source.lat, req.source.lon), (req.destination.lat, req.destination.lon), max_routes=req.max_routes)
            except (requests.RequestException, RuntimeError) as e:
                raise HTTPException(502, f"routing service failed: {e}")
            out = compare_routes(rts, slat, slon, z, fc().vg)
            out["air_quality_as_of"] = end.strftime("%Y-%m-%dT%H:%M:00+05:30")
            return out
        return guarded(run)

    @app.get("/api/v1/models")
    def models():
        return {"current": registry.current_version(base), "versions": registry.list_versions(base)}

    @app.post("/api/v1/models/promote")
    def promote(req: PromoteRequest, x_admin_token: Optional[str] = Header(None)):
        token = os.environ.get("AIRSENSE_ADMIN_TOKEN")
        if not token or x_admin_token != token:
            raise HTTPException(403, "admin token missing or wrong")
        try:
            registry.promote(req.version, base, reason="api")
        except FileNotFoundError as e:
            raise HTTPException(404, str(e))
        fc().bundle = model_loader(req.version, base)
        return {"current": req.version}

    return app


app = create_app()
