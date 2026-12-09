// Pure rules for WHEN to alert. No database, no network, so they are easy to test.
const ORDER = ["Good", "Satisfactory", "Moderate", "Poor", "Very Poor", "Severe"];
const rank = (c) => ORDER.indexOf(c);

/**
 * state     : the user's alertState { armed, lastSentAt, lastCategory, lastAqi }
 * current   : estimated AQI right now      peak: highest forecast AQI in the next 24 h
 * threshold : the user's alert threshold   category/aqi/type: what triggered it (only needed when triggered)
 * Rules: alert when current or forecast peak reaches the threshold; then stay quiet until the air drops
 * below 90% of the threshold (re-arm), unless it gets a whole category worse; never more than one alert per cooldown.
 */
function decideAlert({
  state = {}, current, peak, threshold, type = null, aqi = null, category = null,
  now = new Date(), cooldownHours = 6, rearmFactor = 0.9,
}) {
  const armed = state.armed !== false;
  const next = {
    armed,
    lastSentAt: state.lastSentAt || null,
    lastCategory: state.lastCategory || null,
    lastAqi: state.lastAqi ?? null,
  };
  const triggered = current >= threshold || peak >= threshold;

  if (!triggered) {
    if (Math.max(current, peak) < threshold * rearmFactor) next.armed = true;
    return { send: false, type: null, newState: next };
  }

  const hoursSince = state.lastSentAt ? (now - new Date(state.lastSentAt)) / 36e5 : Infinity;
  const worse = Boolean(category && state.lastCategory && rank(category) > rank(state.lastCategory));
  const send = (armed && hoursSince >= cooldownHours) || worse;

  if (send) {
    next.armed = false;
    next.lastSentAt = now;
    next.lastCategory = category;
    next.lastAqi = aqi;
  }
  return { send, type, newState: next };
}

module.exports = { decideAlert, ORDER };
