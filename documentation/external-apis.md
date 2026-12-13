# External APIs

AirSense uses four external data services. Each runs in its own file under `backend/services/`,
so a failure in one does not affect the others. Browser push notifications use a fifth,
separate mechanism, described at the end.

| Service | Used for | Authentication | File |
|---|---|---|---|
| OpenAQ v3 | Raw pollutant concentrations from monitoring stations | `X-API-Key` header | `openaqService.js` |
| WAQI | Overall AQI and pollutant sub-indices | Token in the query string | `waqiService.js` |
| OpenWeatherMap | Weather, and place-name search (geocoding) | `appid` query parameter | `weatherService.js`, `geocodeService.js` |
| TomTom Traffic Flow | Speed and congestion on the nearest road | `key` query parameter | `trafficService.js` |

All keys are read from `backend/.env`. Requests time out after 8 seconds.

## Free limits at a glance

Checked on 13 December 2026. Providers change their limits, so check again before relying on
them.

| Service | Free limit | What happens when exceeded |
|---|---|---|
| OpenAQ | 60 requests per minute and 2,000 per hour, per key | HTTP 429 |
| WAQI | 1,000 requests per second, per token | Not stated |
| OpenWeatherMap | 60 calls per minute and 1,000,000 per month (includes geocoding) | Not tested |
| TomTom | See the TomTom section: two pages give different figures | Not tested |

## OpenAQ

- **Why:** raw concentrations in µg/m³ from government monitoring stations.
- **How it works:** find stations within 25 km, take the nearest three, read each
  station's latest values, and match each reading to a pollutant using the station's
  sensor list. Only µg/m³ readings are kept (stations also report some gases in ppb).
  Readings older than 24 hours or negative are ignored.
- **Fallback:** if the nearest station lacks a pollutant, the next nearest station supplies
  it. The response shows which station and how far.
- **Limits:** 60 requests per minute and 2,000 per hour for a free key. Going over returns
  HTTP 429, and the response headers (`x-ratelimit-used`, `x-ratelimit-remaining`,
  `x-ratelimit-reset`) show how much is left. One lookup in AirSense needs at least four
  requests (one search plus the latest values of up to three stations), so frequent
  refreshes, or hourly alerts for many users, could reach the hourly limit.
- **Planned:** OpenAQ v3 is also the intended live data source for the forecasting model, so
  its limits matter more once the forecast stops replaying the 2022-2024 dataset.
- **Observed:** at one test location the nearest station had no PM10 sensor, and a station
  2.5 km away supplied it. At another location there was no station within 25 km.

## WAQI

- **Why:** a single overall AQI for the nearest station, as a cross-check against OpenAQ.
- **Important:** the pollutant values are AQI sub-index values, not concentrations. They are
  stored with `unit = AQI`.
- **Limits:** the default quota is 1,000 requests per second per token, which my app will
  not come close to.
- **Terms of use:** WAQI requires attribution to the World Air Quality Index project and the
  originating agency, and says the data may not be redistributed as cached or archived data
  or sold. AirSense stores WAQI readings in InfluxDB for its own history. I read the terms
  as a ban on republishing the data, but I have not confirmed this, and it should be checked
  before any public release.
- **Observed:** WAQI always returns its nearest station, however far away. For Chatra,
  Jharkhand, that was a station in Gaya, Bihar.

## OpenWeatherMap

- **Why:** temperature, humidity, wind, pressure, rainfall and conditions. Weather affects
  air quality, so it is needed for the forecasting module.
- **Also used for:** searching places by name (the location search in the app).
- **Limits:** the free plan allows 60 calls per minute and 1,000,000 calls per month, and
  includes the geocoding API. A new key can take a while to activate.
- **Geocoding:** each search returns at most 5 places, ranked by importance or population.
  I suspect this is why small villages often do not appear: larger places and places with
  the same name fill the five slots first. I have not confirmed this. Adding a country code
  (for example `,,IN`) to the query might help.
- **Observed:** the response omits `rain` when it is not raining. The app treats that as
  0 mm. The place name returned is the nearest place in their list, which may not be the
  user's own town.

## TomTom Traffic Flow

### Provider comparison

| Provider | Notes | Status |
|---|---|---|
| TomTom Traffic Flow | Current speed against free-flow speed on the nearest road. Free plan, no credit card | **Chosen** |
| HERE Traffic | Similar flow data, free plan | Not tested |
| Google Maps | Traffic-aware route times, needs a billing account | Not tested, billing is a barrier |

### Notes on TomTom

- **Why chosen:** simple request, one location in and one reading out, and no billing needed.
- **Limits:** TomTom's own pages disagree. The developer pricing page offers 2,500 free
  non-tile requests per day. The newer documentation pricing page lists a monthly free
  allowance per API instead, and shows 20,000 per month for Traffic Flow segment data. The
  default speed limit is between 5 and 50 requests per second. I did not reach any of these
  limits. The figure shown in my own TomTom dashboard is the one that applies to my key.
- **Coverage:** tested at Patna (the nearest road was a smaller road, class FRC4) and
  returned data. I did not test coverage across other areas.
- **Observed:** the response has no measurement time, so stored traffic points use the time
  of my request.

## Web Push (browser push services)

- **Why:** to deliver alert notifications when the app is not open.
- **How it works:** the backend signs each push message with a pair of VAPID keys and sends
  it to the push service of the user's browser, which delivers it to the browser. No account
  or paid plan is needed.
- **Keys:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` in `backend/.env`,
  generated with `npx web-push generate-vapid-keys`.
- **Limits:** needs HTTPS (or localhost), a granted permission and a supported browser. A
  subscription belongs to one browser.

## Failure testing

Each wrong value was set for one run only, in the command line, so `.env` was not changed.

| Test | What I did | Result |
|---|---|---|
| Bad weather key | Started the backend with a wrong weather key | Weather unavailable, the other sources worked |
| Bad WAQI token | Started the backend with a wrong WAQI token | WAQI unavailable, the other sources worked |
| All keys wrong | Started the backend with all four keys wrong | HTTP 502 with 4 errors, the server stayed up |

Observation: with an invalid WAQI token the message says "no data for this location". The
real cause is the token.

Not tested: HTTP 429 (rate limit) responses.