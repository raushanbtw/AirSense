# AirSense Milestone 2 - AI Air Quality Prediction and Pollution Estimation

## What was built
| Day | Deliverable | Files |
|---|---|---|
| 1 | Dataset analysis and preprocessing | `prepare_data.py`, `reports/day1/` (6 graphs, `cleaning_report.txt`) |
| 2 | LSTM and GRU, MAE/RMSE, comparison, model selection | `train_models.py`, `models/run1/` |
| 3 | IDW and Kriging, leave-one-out comparison, AQI map | `match_coordinates.py`, `spatial_interp.py`, `reports/day3/` |
| 4 | Route pollution estimator | `route_estimator.py` |
| 5 | FastAPI service, health classification, retraining, versioning, tests | `api.py`, `forecaster.py`, `health.py`, `registry.py`, `retrain.py`, `backtest.py`, `test_system.py` |

## Data
Cleaned hourly CPCB-style data, 2022-2024, 559 stations; 307 kept (>= 70% AQI coverage); 292 have trusted coordinates
(matched from OpenAQ candidates by name, city and provider). `hour` is IST. AQI and pollutant columns are 24-hour
(CO and ozone 8-hour) rolling averages. Invalid values (caps, impossible temperature/wind) are set to missing; gaps up to 6 h are
interpolated; longer gaps are never used in a training window.

## Forecast model (Day 2)
72 hours of input (AQI, PM2.5, PM10, NO2, temperature, humidity, wind speed, plus hour/weekday/month sin-cos) -> next 24 hours of AQI.
LSTM and GRU, 2 layers x 64 units, predicting the change from the last AQI. Split by time (train to May 2024, validation Jun-Aug,
test Sep-Dec 2024) and by station (46 stations never trained on).

Test results (AQI units; persistence = repeat last value):

| Test set | Persistence MAE / RMSE | LSTM MAE / RMSE | GRU MAE / RMSE |
|---|---|---|---|
| Seen stations | 17.78 / 33.98 | 15.12 / 28.31 | 15.09 / 28.33 |
| Never-seen stations | 18.42 / 34.38 | 15.60 / 28.42 | 15.61 / 28.47 |
| Patna | 23.57 / 40.75 | 19.54 / 33.66 | 19.67 / 33.73 |

LSTM and GRU perform almost identically; LSTM was selected on seen-station RMSE.

## Spatial interpolation (Day 3)
Leave-one-out on 600 sampled hours (157,968 estimates), 16 nearest stations per estimate.

| Method | MAE | RMSE | Bihar RMSE | Patna RMSE |
|---|---|---|---|---|
| Nearest station | 41.10 | 62.39 | 86.27 | 93.37 |
| IDW power 1 | 34.50 | 51.04 | 68.70 | 66.13 |
| IDW power 2 | 35.08 | 52.20 | 73.23 | 72.96 |
| IDW power 3 | 35.81 | 53.48 | 75.63 | 78.06 |
| Ordinary Kriging | 33.48 | 49.32 | 67.84 | 65.54 |

Kriging selected. Variogram: exponential, nugget 0.25, sill 0.88, range 45 km (standardised).
Estimates are moderate (about +-35-50 AQI); the map blanks cells > 100 km from any station.

## Route estimator (Day 4)
OSRM returns up to 3 alternative routes -> each route is cut into ~1 km segments -> Kriging estimates the AQI at every segment ->
exposure = sum(AQI x minutes) -> the cleanest route is recommended only if it cuts exposure by >= 5%, with the extra minutes stated.

## API (Day 5)
Run: `uvicorn api:app --port 8000`

| Endpoint | Purpose |
|---|---|
| `GET /health` | service and active model version |
| `GET /api/v1/aqi/estimate?lat=&lon=` | current AQI at any point (Kriging) with uncertainty |
| `GET /api/v1/forecast?lat=&lon=[&asthma&heart_disease&elderly&child&pregnant]` | 24-hour forecast, CPCB category per hour, health advice |
| `GET /api/v1/health-impact?aqi=` | CPCB category and advice for a value and profile |
| `POST /api/v1/routes/compare` | `{source:{lat,lon}, destination:{lat,lon}}` -> ranked routes with exposure |
| `GET /api/v1/models` | all versions and the active one |
| `POST /api/v1/models/promote` | switch version (header `X-Admin-Token`) |

Health classification uses the CPCB bands (Good 0-50, Satisfactory 51-100, Moderate 101-200, Poor 201-300, Very Poor 301-400,
Severe 401-500). Users with asthma, heart disease, children, elderly or pregnancy are advised one band more cautiously
(rule of thumb, not medical advice).

## Retraining and versions
`python retrain.py` trains a new version (`models/vYYYYMMDD`), scores it and the current model on the same test windows, and promotes it only if RMSE
improves by >= 1%. Every run is logged in `models/retrain_log.jsonl`; promotions in `models/registry_log.jsonl`; `models/CURRENT` names the active version.
Weekly schedule (cron): `0 3 * * 0 cd ~/CODING/Infosys/AirSense/ml && .venv/bin/python retrain.py >> retrain.log 2>&1`

## Testing
- `pytest -q test_system.py`: health bands, interpolation, segmentation, route ranking, forecast pipeline, backtest runner, registry, every API endpoint and error code.
- `python backtest.py --n 300`: end-to-end accuracy on held-out stations and test-period hours (interpolated inputs -> model -> forecast vs what happened).

## Known limitations
- The service reads station data through a provider. `DatasetProvider` replays the 2022-2024 data (demo/tests/backtests). `LiveProvider`
  (`AIRSENSE_PROVIDER=live`) uses OpenAQ v3 hourly history for the nearest stations and Open-Meteo weather at the searched point, and rebuilds the
  CPCB-style 24-hour rolling AQI. Live AQI uses only PM2.5, PM10 and NO2 (the highest of those sub-indices) to stay within the 60 requests/minute limit.
- Forecast quality depends on a station being nearby; confidence is reported as high / medium / low from the distance and missing hours.
- 24-hour forecasts do not use future weather.
- Interpolation error is largest where stations are sparse and where nearby stations disagree (Patna).
- OSRM's public server is for development; use a hosted or paid routing service in production.
