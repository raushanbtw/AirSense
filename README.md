# AirSense

AirSense is a location-aware air quality platform. It pulls live AQI, pollutant, weather and traffic data for the user's location (or any searched place), forecasts AQI for the next 24 hours with LSTM/GRU models, recommends lower-pollution routes, and sends personalized health alerts and web push notifications.

---

## Contents

1. [Features](#features)
2. [Tech stack](#tech-stack)
3. [Architecture](#architecture)
4. [Project structure](#project-structure)
5. [Getting started](#getting-started)
6. [Environment variables](#environment-variables)
7. [ML pipeline](#ml-pipeline)
8. [API overview](#api-overview)
9. [Testing](#testing)
10. [Troubleshooting](#troubleshooting)
11. [Project status and limitations](#project-status-and-limitations)

---

## Features

**Live data (Milestone 1)**
- Browser GPS with permission, timeout and unsupported-browser handling
- AQI and pollutants (PM2.5, PM10, NO2, O3, CO) from OpenAQ and WAQI
- Weather and traffic data, cleaned and combined into one environment response
- Readings stored in InfluxDB as a time series
- User registration and health profiles (asthma, elderly, children) in MongoDB
- Dashboard with an interactive pollution map

**Forecasting (Milestone 2)**
- LSTM and GRU models: 72 h of history in, 24 h of AQI forecast out
- Spatial interpolation (IDW and Kriging) to estimate AQI between stations
- Route pollution estimator
- FastAPI prediction service with model registry, retraining and backtesting

**Advisory and alerts (Milestone 3)**
- Low-AQI route recommendation
- Threshold-based alerts (for example AQI above 150) with short health advice
- Web push notifications (VAPID, service worker)
- User preferences and health-based advisories
- History page: past 24 h and next 24 h AQI as one gradient chart, for your location or a searched place
- Light and dark themes with separate logos

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React (Vite), Recharts, Leaflet, lucide-react |
| Backend | Node.js, Express, Mongoose |
| Databases | MongoDB (users, alerts, push subscriptions), InfluxDB 2.x (readings) |
| ML service | Python, PyTorch, FastAPI, DuckDB |
| Data sources | OpenAQ, WAQI, weather provider, traffic provider |
| Notifications | Web Push (VAPID) |

---

## Architecture

```
React (:5173) ──► Express API (:5000) ──► MongoDB
                        │            ──► InfluxDB
                        ├──► OpenAQ / WAQI / Weather / Traffic APIs
                        └──► /api/ml proxy ──► FastAPI ML service (:8000)
```

The browser only talks to Express. Express fetches external data, stores it, and forwards prediction requests to the Python service.

---

## Project structure

```
AirSense/
├── backend/
│   ├── config/          db.js (MongoDB), influx.js (InfluxDB)
│   ├── models/          Alert, PushSubscription, User
│   ├── routes/          airQuality, alert, environment, geocode, history,
│   │                    location, ml, settings, traffic, user, weather
│   ├── services/        openaq, waqi, weather, traffic, geocode,
│   │                    environment, storage, alert, push
│   ├── utils/           alertLogic.js, clean.js, geo.js
│   ├── scripts/         collect.js, testAlertLogic.js, testAlertService.js
│   └── server.js
├── frontend/
│   ├── public/          sw.js (push service worker), icons
│   └── src/
│       ├── assets/      hero, dark and light logos
│       ├── components/  cards, charts, maps, sidebar, header, alerts/
│       ├── hooks/       useAqiTimeline, useEnvironment, useForecast,
│       │                useLocation, useTheme, useUserProfile, useIsMobile
│       ├── pages/       Dashboard, History, Profile, RoutesPage, ui-theme.css
│       ├── services/    alertApi, environmentService, locationService,
│       │                mlService, timelineService, userService
│       └── utils/       aqiColors, levels, push, sharedLocation
├── ml/
│   ├── api.py           FastAPI prediction service
│   ├── prepare_data.py  cleaning and training windows
│   ├── train_models.py  LSTM vs GRU training
│   ├── spatial_interp.py, route_estimator.py, forecaster.py, providers.py
│   ├── registry.py, retrain.py, backtest.py, health.py, cpcb.py
│   ├── match_coordinates.py
│   ├── test_system.py, test_live.py
│   ├── data/            prepared arrays, metadata, cleaned dataset (not in Git)
│   ├── models/          run1/ (lstm.pt, gru.pt, best.pt, metrics), CURRENT, registry log
│   ├── reports/         EDA, interpolation and backtest outputs
│   └── MILESTONE2.md
├── documentation/       setup guide, API endpoints, database design,
│                        external APIs, known limitations, test evidence
└── README.md
```

---

## Getting started

### Prerequisites

- Node.js 18+ and npm
- Python 3.10+ (developed on 3.14)
- MongoDB (local or Atlas)
- InfluxDB 2.x with an organization, a bucket named `environment_data` and an API token
- Optional: a CUDA GPU to train faster

### 1. Clone

```bash
git clone https://github.com/raushanbtw/AirSense.git
cd AirSense
```

### 2. Backend (port 5000)

```bash
cd backend
npm install
cp .env.example .env      # fill in the values below
npm run dev
```

Check: http://localhost:5000/api/health

### 3. Frontend (port 5173)

```bash
cd frontend
npm install
cp .env.example .env      # set the backend API URL
npm run dev
```

### 4. ML service (port 8000)

```bash
cd ml
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn api:app --port 8000
```

Check: http://127.0.0.1:8000/docs

### Start order

MongoDB and InfluxDB, then the ML service, backend and frontend (three terminals). The app still loads without the ML service, but forecast cards will show an error.

---

## Environment variables

Set these in `backend/.env`. Never commit this file.

| Variable | Purpose |
|---|---|
| `PORT` | Backend port (5000) |
| `MONGO_URI` | MongoDB connection string |
| `INFLUX_URL` | InfluxDB URL (`http://localhost:8086`) |
| `INFLUX_TOKEN` | InfluxDB API token |
| `INFLUX_ORG` | InfluxDB organization |
| `INFLUX_BUCKET` | Bucket name (`environment_data`) |
| `OPENAQ_API_KEY` | OpenAQ API key |
| `WAQI_TOKEN` | WAQI API token |
| `WEATHER_API_KEY` | Weather provider key |
| `TRAFFIC_API_KEY` | Traffic provider key |
| `ML_SERVICE_URL` | ML service URL (`http://127.0.0.1:8000`) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Web push keys |
| `VAPID_SUBJECT` | `mailto:` contact address for push |

Generate VAPID keys:

```bash
npx web-push generate-vapid-keys
```

The frontend `.env` holds the backend URL (see `frontend/.env.example`).

---

## ML pipeline

Run from `ml/` with the virtual environment active.

| Step | Command | Output |
|---|---|---|
| 1. Prepare data | `python prepare_data.py` | Cleaned data, windows, scaler in `data/prepared/` |
| 2. Train | `python train_models.py` | LSTM and GRU in `models/runN/`, best model marked |
| 3. Interpolate | `python spatial_interp.py` | Variogram, method comparison, AQI grid in `reports/day3/` |
| 4. Backtest | `python backtest.py` | `reports/day5/backtest.json` |
| 5. Retrain | `python retrain.py` | New registered model version |
| 6. Test | `python test_system.py` | End-to-end check of the ML service |

**Model setup:** 307 stations, hourly data, CPCB AQI as target, 72 h input and 24 h output. Training metrics are in `models/run1/metrics.json` and plots in `models/run1/plots/`.

**Data:** the model uses hourly Indian station data for 2022 to 2024 (about 12 million rows after cleaning). It is too large for Git, so retraining needs your own copy of the dataset. `ml/.gitignore` excludes data and generated files.

---

## API overview

All routes are under `/api` on the Express backend. Full details are in `documentation/api-endpoints.md`.

| Route group | Purpose |
|---|---|
| `/users` | Registration and health profiles |
| `/location` | Validate and store coordinates |
| `/air-quality` | AQI and pollutants for a location |
| `/weather`, `/traffic` | Weather and traffic data |
| `/environment` | Combined environment data |
| `/geocode` | Place search |
| `/history` | Past AQI for the History chart |
| `/ml` | Forecasts and route estimates (proxied to FastAPI) |
| `/alerts`, `/settings` | Alerts, preferences, push subscriptions |

---

## Testing

| What | How |
|---|---|
| Alert logic | `node backend/scripts/testAlertLogic.js` |
| Alert service | `node backend/scripts/testAlertService.js` |
| Data collection | `node backend/scripts/collect.js` |
| ML system | `python ml/test_system.py` |
| Live provider | `python ml/test_live.py` |
| API and database evidence | `documentation/evidence/` (screenshots) |

---

## Troubleshooting

| Problem | Likely cause and fix |
|---|---|
| Forecast cards show an error | ML service not running, or `ML_SERVICE_URL` is wrong |
| Backend crashes on start | MongoDB or InfluxDB not running, or wrong credentials in `.env` |
| CORS error in the browser | The frontend URL is not allowed in the backend CORS setting |
| "Place search failed" | Geocoding provider rate limit; wait a moment and retry |
| No data for a location | Provider has no station nearby; try a larger city |
| Push notifications do not arrive | Needs HTTPS or `localhost`, notification permission, and VAPID keys set |
| Past curve missing for a searched place | No stored history for that location in InfluxDB |

---

## Project status and limitations

**Working:** live location, AQI, weather and combined environment data with InfluxDB storage; user profiles and health settings; dashboard, map, route recommendation, alerts and push; History chart; trained and registered LSTM/GRU models with backtesting.

**Limitations:**
- The models were trained on 2022 to 2024 data. Unless the live provider feeds them current observations, forecasts can replay historical data instead of reflecting today's air. Verify this before trusting the forecast chart.
- Free API tiers (especially traffic and geocoding) have rate limits and patchy coverage.
- Sign-in is email only, with no password. This is fine for a demo, not for production.
- Forecast accuracy drops for sudden pollution spikes. See `models/run1/metrics.json` and `reports/day5/backtest.json` for measured error.

---

## Author

Raushan. Built as part of an Infosys project track.
