# Setup Guide

How to install and run AirSense. AirSense has three parts that run side by side: the Node.js
backend (port 5000), the Python ML service (port 8000) and the React frontend (port 5173).

## Requirements

| Tool | Used for |
|---|---|
| Git | Version control |
| Node.js and npm | Backend (Express) and frontend (React with Vite) |
| Python 3 with `venv` | ML service (FastAPI, PyTorch) |
| Docker | Running MongoDB and InfluxDB locally |

Check them:

```bash
git --version
node --version
npm --version
python --version
docker --version
```

## Project structure

```
AirSense/
├── backend/          Express API, services, database connections, push notifications
├── frontend/         React dashboard (Vite)
├── ml/               Python ML service (FastAPI): forecasting, AQI estimate, route exposure
├── documentation/    These documents and evidence screenshots
└── README.md
```

## 1. Clone the repository

```bash
git clone https://github.com/raushanbtw/AirSense.git
cd AirSense
```

## 2. Start the databases (Docker)

First time only:

```bash
docker run -d --name influxdb -p 8086:8086 -v influxdb-data:/var/lib/influxdb2 influxdb:2
docker run -d --name mongodb -p 27017:27017 -v mongo-data:/data/db mongo:7
```

After a reboot:

```bash
docker start influxdb mongodb
docker ps
```

Both containers should show `Up`.

### Docker permission note (Arch Linux)

If `docker ps` says `permission denied`, add your user to the docker group and log out and in:

```bash
sudo usermod -aG docker $USER
```

If the Docker service fails with `Failed to create bridge docker0`, the running kernel may be
older than the installed one after a system update. Rebooting fixed it for me.

### Set up InfluxDB

1. Open http://localhost:8086 and click **Get Started**.
2. Create a user, organization `AirSense`, and bucket `environment_data`.
3. Copy the API token shown. It is displayed only once. A new token can be created under
   **Load Data**, then **API Tokens**.

## 3. Get the API keys

| Service | Where | Notes |
|---|---|---|
| OpenAQ | explore.openaq.org/register | The key is emailed to you |
| WAQI | aqicn.org/data-platform/token | Token arrives by email |
| OpenWeatherMap | openweathermap.org | Used for weather and for place search. New keys can take a while to activate |
| TomTom | developer.tomtom.com | Check that the Traffic API is enabled for the key |

## 4. Generate the push notification keys

Push notifications use VAPID keys. Generate a pair once:

```bash
npx web-push generate-vapid-keys
```

Copy the public and private key into `backend/.env` in the next step.

## 5. Configure the backend

```bash
cd backend
npm install
cp .env.example .env
```

Fill in `backend/.env`. No spaces around `=`, no quotes:

```
PORT=5000
MONGO_URI=mongodb://localhost:27017/airsense
INFLUX_URL=http://localhost:8086
INFLUX_TOKEN=
INFLUX_ORG=AirSense
INFLUX_BUCKET=environment_data
OPENAQ_API_KEY=
WAQI_TOKEN=
WEATHER_API_KEY=
TRAFFIC_API_KEY=
ML_SERVICE_URL=http://127.0.0.1:8000
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:your-email@example.com
```

`.env` is listed in `.gitignore` and must never be committed. `.env.example` has the same
names with empty values and is safe to commit.

Optional, to regenerate the API documentation page after changing routes:

```bash
npm run swagger
```

## 6. Set up the ML service

```bash
cd ../ml
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

The service loads the trained model from `ml/models/CURRENT`. The raw air quality datasets are
very large and are not stored in the repository. If `ml/models/` has no trained model after
cloning, the data has to be prepared and the models trained first with `prepare_data.py` and
`train_models.py`.

## 7. Configure the frontend

```bash
cd ../frontend
npm install
cp .env.example .env
```

`frontend/.env` contains:

```
VITE_API_URL=http://localhost:5000/api
```

Do not put secrets in this file. Anything starting with `VITE_` is visible in the browser.

## 8. Run the application

Terminal 1, backend:

```bash
cd backend
node server.js
```

Expected output:

```
Server running on port 5000
MongoDB connected
```

Terminal 2, ML service:

```bash
cd ml
source .venv/bin/activate
uvicorn api:app --port 8000
```

Terminal 3, frontend:

```bash
cd frontend
npm run dev
```

Open http://localhost:5173.

The backend works without the ML service, but the forecast, route comparison and history
chart need it.

## 9. Check that it works

```bash
curl http://localhost:5000/api/health
curl "http://localhost:5000/api/environment?lat=25.5941&lon=85.1376"
curl http://127.0.0.1:8000/health
```

The first returns `{"status":"ok"}`. The second returns air quality, weather and traffic. The
third checks that the ML service is running.

API documentation (Swagger UI):

- Node.js API: http://localhost:5000/docs
- ML API: http://localhost:8000/docs

## Troubleshooting

| Problem | Cause and fix |
|---|---|
| `MongoDB connection failed` | The MongoDB container is not running. Run `docker start mongodb` |
| Environment endpoint reports `unavailable` sources | Check the matching key in `backend/.env`, and the error printed in the backend terminal |
| `EAI_AGAIN` or timeout errors on every provider | No internet or DNS problem on the computer |
| Page is blank | Open the browser console (`F12`). A file may contain a pasted `cat >` command or may be empty |
| Browser shows the wrong location | Use the search box or coordinate fields in the Current Location card |
| `Cannot GET /api/...` | The backend was not restarted after a new route was added |
| `nodemon: command not found` | nodemon is not installed. Run `node server.js` instead, or `npm install --save-dev nodemon` |
| `Cannot find module './swagger-output.json'` | The API documentation file was not generated. Run `npm run swagger` in `backend` |
| `Cannot GET /docs` | The backend was not restarted after the Swagger code was added to `server.js` |
| Forecast, routes or History chart show an error | The ML service is not running. Start `uvicorn api:app --port 8000` in `ml`, and check `ML_SERVICE_URL` |
| No push notification appears | Allow notifications in the browser, use `localhost` or HTTPS, and check the VAPID keys in `backend/.env` |
| Searching a small village or area finds nothing | Place search uses the OpenWeatherMap geocoding API, which lists mainly cities and towns. Type the coordinates instead, for example `25.61, 85.14` |