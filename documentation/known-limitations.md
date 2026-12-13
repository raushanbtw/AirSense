# Known Limitations

Problems and limits I found while building AirSense (Milestones 1 to 3).

## Location

- **Browser location can be wrong.** On my Linux computer the browser reported a position
  roughly 165 km from where I actually was. Desktop browsers without GPS estimate from the
  internet connection. The app shows the browser's reported accuracy and offers a place
  search and manual coordinates.
- **Place search is ambiguous.** Several places share a name (five places called Chatra),
  so the user must choose from a list that includes the state. A searched place is the
  centre of the town, which can be several kilometres from the user.
- **Place search misses small places.** Search uses the OpenWeatherMap geocoding API, which
  is built around cities and towns. Many small villages and small areas do not appear, and
  searching for them often returns nothing. Entering coordinates (for example `25.61, 85.14`)
  works as a workaround. Search-as-you-type also depends on the provider's rate limits and on
  how well it handles partial words.

## Air quality data

- **Monitoring stations are sparse outside big cities.** For a location in Jharkhand,
  OpenAQ had no station within 25 km, and the nearest WAQI station was in another district
  (Aurangabad, roughly 55 km away by my estimate). For Chatra it was in Gaya, in Bihar.
  The AQI therefore describes that station's area, not the user's. The app shows the
  station name and distance, and warns when the station is more than 25 km away.
- **Two sources, two units.** OpenAQ gives µg/m³. WAQI gives AQI sub-index values. They are
  stored separately and cannot be compared directly.
- **Gases may be missing from OpenAQ.** At one station OpenAQ returned no NO2, CO or SO2.
  My guess is that only their ppb sensors had fresh data, and the app keeps only µg/m³.
  I have not confirmed this.
- **Readings lag.** Station data is often one to two hours old. The dashboard shows the
  measurement time, not the request time.
- **Mixed stations.** Pollutants in the OpenAQ table can come from different stations (for
  example PM2.5 from the nearest and PM10 from one 2.5 km away). Each row shows its own
  station and distance.
- **Same timestamp on two stations.** Two WAQI stations showed the same measurement time.
  This may be WAQI's update schedule, but I have not confirmed it.

## Weather

- A missing `rain` value is assumed to mean 0 mm.
- The place name shown is the nearest place in the provider's list, not necessarily the
  user's town.

## Traffic

- Coverage was tested at one location. Smaller roads in rural areas may have no data.
- Traffic has no measurement time, so the stored time is the time of my request.
- The congestion levels (`low` below 0.1, `moderate` below 0.3) are my own cut-offs.
- Every request stores a new traffic point, so traffic data grows quickly with use. There is
  no limit on storage frequency yet.
- Traffic depends on the free tier of the provider, with rate limits and limited coverage.

## Forecasting and ML (Milestone 2)

- **The forecast is not live yet.** The "next 24 hours" values currently replay the 2022-2024
  dataset, so the forecast timestamps end at 31 Dec 2024. Until a live data provider (OpenAQ
  v3) feeds the model, the forecast is a demonstration and not a true prediction for today.
  The app labels this, but a user could still mistake it for a real forecast.
- **Training coverage is limited.** The models were trained on 307 stations across India
  (hourly data, 2022-2024), with a 72-hour input and a 24-hour output. Areas with no station
  nearby are covered only by interpolation (IDW and Kriging), and the estimate gets less
  reliable the further the point is from a station. Small villages and remote areas are not
  covered reliably.
- **Evaluation was done on historical data.** The backtest uses past data, not live
  predictions checked against what happened afterwards.
- **Route exposure is an estimate.** It is built from interpolated AQI along the route, so
  it inherits the station coverage limit above. It measures pollution exposure, not travel
  time, so the lowest-exposure route can be a slower one.

## Alerts, dashboard and routes (Milestone 3)

- **Alerts depend on a threshold the user sets.** There is no default AQI threshold, so a
  user gets no alerts until they choose one. Alerts are triggered every 1 hour for the same
  place.
- **Push notifications need browser support.** Web Push needs HTTPS (or localhost), a
  granted permission and a supported browser, and some mobile browsers restrict it. A
  subscription belongs to one browser, so the same user on another device must allow
  notifications again.
- **History graph.** Observed AQI exists only where readings were collected. A searched
  place may show the forecast but little or no observed history.
- **Auto-generated API docs.** The Swagger page was generated from the routes, so request
  parameters and bodies are not fully described, and everything is grouped under "default".
  The Node API and the ML service have separate documentation pages.

## Application and security

- **No authentication.** Anyone who can reach the API can create a user and read a user by
  ID. Sign-in is by email only, with no password. Anyone who knows an email address can open
  that profile, including its health settings, and edit it. The lookup also reveals whether
  an email is registered. This is acceptable for local development with test data only.
  Before real use it needs a password stored as a hash and a login token checked on every
  user request.
- **Local MongoDB has no password.** The container is only reachable on my computer. A
  deployed version would need authentication.
- **CORS** allows only `http://localhost:5173`.
- Secrets (database tokens, API keys and the VAPID private key) live in `backend/.env` and
  are excluded from Git. The InfluxDB token was pasted into a chat during development and
  should be replaced before any deployment.
- `npm install` in the frontend reported 4 moderate vulnerabilities in dependencies. I did
  not change them.
- The map shows stations only. There is no pollution heat layer.

## Testing

- HTTP 429 (rate limit) was not triggered.
- There is no full automated test suite. Testing was done with curl, the browser,
  screenshots and a few scripts (alert logic and alert delivery in the backend, and system
  tests in the ML service).
- Testing was done mostly in the Patna area, with a few checks near Chatra and Aurangabad.

## Not done yet

- A live data provider for the forecast, so predictions use today's readings.
- Real authentication (password hashing and login tokens).
- More monitoring sources and a geocoder with better village-level coverage.
- A proper automated test suite.