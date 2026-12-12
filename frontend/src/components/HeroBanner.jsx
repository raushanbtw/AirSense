import { useEffect, useRef, useState } from "react";
import { LocateFixed, MapPin, Search } from "lucide-react";
import HeroImage from "./HeroImage";
import { aqiCategory, aqiMood, formatTime } from "../utils/aqiColors";
import { searchPlaces } from "../services/locationService";
import AqiMeter from "./AqiMeter";

function HeroBanner({
  coords,
  locationError,
  locationLoading,
  onRequest,
  onManual,
  waqi,
  envLoading,
  envError,
  previewAqi,
  alertThreshold = 100,
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const reqId = useRef(0); // ignores outdated responses

  const realAqi = typeof waqi?.aqi === "number" ? waqi.aqi : null;
  const aqi = previewAqi ?? realAqi;
  const category = aqiCategory(aqi);
  const mood = aqiMood(aqi);
  const distance = waqi?.station?.distanceKm;

  const clearSearch = () => {
    reqId.current++; // cancels any search still running
    setResults([]);
    setSearchError(null);
    setSearching(false);
  };

  const runSearch = async (q) => {
    const id = ++reqId.current;
    setSearching(true);
    setSearchError(null);
    try {
      const places = await searchPlaces(q);
      if (id !== reqId.current) return;
      setResults(places);
      if (places.length === 0) {
        setSearchError("No places found. Try another spelling, or add the state name.");
      }
    } catch (err) {
      if (id !== reqId.current) return;
      setSearchError(err.response?.data?.error || "Search failed. Please try again.");
    } finally {
      if (id === reqId.current) setSearching(false);
    }
  };

  // search while typing; clear everything when the box is emptied
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      clearSearch();
      return;
    }
    const t = setTimeout(() => runSearch(q), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Enter / Search button
  const submitSearch = () => {
    const q = query.trim();
    if (q.length < 2) {
      setSearchError("Type at least 2 characters.");
      return;
    }
    runSearch(q);
  };

  const choosePlace = (place) => {
    const label = [place.name, place.state, place.country].filter(Boolean).join(", ");
    onManual(place.latitude, place.longitude, label);
    clearSearch();
    setQuery("");
  };

  return (
    <section className={`hero mood-${mood}`}>
      <HeroImage mood={mood} />
      <div className="hero-shade" />

      <div className="hero-body">
        <div className="hero-aqi">
          <div className="hero-aqi-top">
            <span className="hero-label">Current AQI</span>
            <span className="hero-pill" style={{ background: category.color }}>
              {category.label}
            </span>
          </div>
          <span className="hero-number">{aqi ?? "--"}</span>
          {previewAqi !== null && <span className="hero-preview">Preview, not real data</span>}
          <AqiMeter aqi={aqi} alert={alertThreshold} color={category.color} />
        </div>

        <div className="hero-main">
          <div className="hero-loc">
            <div className="hero-place">
              <MapPin size={18} />
              <strong>
                {coords ? coords.label || "Selected location" : "No location selected"}
              </strong>
            </div>

            <p className="hero-sub">
              {coords ? (
                <>
                  <span className="hero-coords">
                    Lat: {coords.latitude.toFixed(4)}° | Lon: {coords.longitude.toFixed(4)}°
                  </span>
                  {coords.accuracy != null && (
                    <span className="hero-acc">
                      <span className="hero-coords"> | </span>
                      browser accuracy about {Math.round(coords.accuracy)} m
                    </span>
                  )}
                </>
              ) : (
                "Search for a place or detect your location."
              )}
            </p>

            {waqi && (
              <p className="hero-sub">
                Station: {waqi.station?.name}
                {typeof distance === "number" && ` (${distance} km away)`}
                <span className="hero-measured">
                  <span className="hero-sep"> | </span>
                  measured {formatTime(waqi.timestamp)}
                </span>
              </p>
            )}
            {envLoading && <p className="hero-sub hero-loading">Loading data...</p>}
            {envError && <p className="hero-error">{envError}</p>}
            {locationError && <p className="hero-error">{locationError}</p>}
          </div>

          <div className="hero-find">
            <div className="search-row">
              <div className="searchbar">
                <Search size={18} />
                <input
                  type="text"
                  placeholder="Search location (city, area or landmark)"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && submitSearch()}
                />
                <button
                  type="button"
                  className="search-btn go"
                  onClick={submitSearch}
                  disabled={searching}
                >
                  {searching ? "Searching..." : "Search"}
                </button>
              </div>

              <button
                type="button"
                className="search-btn detect"
                onClick={onRequest}
                disabled={locationLoading}
              >
                <LocateFixed size={16} />
                {locationLoading ? "Locating..." : "Detect Current Location"}
              </button>
            </div>

            {searchError && <p className="hero-error">{searchError}</p>}

            {results.length > 0 && (
              <ul className="results hero-results">
                {results.map((place, i) => (
                  <li key={`${place.latitude}-${place.longitude}-${i}`}>
                    <button type="button" className="link" onClick={() => choosePlace(place)}>
                      {[place.name, place.state, place.country].filter(Boolean).join(", ")}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <details className="hero-details">
              <summary>Enter coordinates instead</summary>
              <div className="coords">
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Latitude"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Longitude"
                  value={lon}
                  onChange={(e) => setLon(e.target.value)}
                />
                <button type="button" onClick={() => onManual(lat, lon)}>
                  Use these
                </button>
              </div>
            </details>
          </div>
        </div>
      </div>
    </section>
  );
}

export default HeroBanner;