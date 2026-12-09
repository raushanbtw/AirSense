const axios = require("axios");

const base = () => process.env.ML_SERVICE_URL || "http://127.0.0.1:8000";

// The ML service names the flags asthma / elderly / child
function profileParams(h = {}) {
  const p = {};
  if (h.asthma) p.asthma = true;
  if (h.elderly) p.elderly = true;
  if (h.children) p.child = true;
  return p;
}

async function getForecast(lat, lon) {
  const { data } = await axios.get(`${base()}/api/v1/forecast`, { params: { lat, lon }, timeout: 90000 });
  return data;
}

async function healthImpact(aqi, healthProfile) {
  const { data } = await axios.get(`${base()}/api/v1/health-impact`, {
    params: { aqi, ...profileParams(healthProfile) },
    timeout: 15000,
  });
  return data;
}

module.exports = { getForecast, healthImpact };
