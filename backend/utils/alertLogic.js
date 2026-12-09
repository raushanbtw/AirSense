// Decides whether a user should get an AQI alert, and what to say.

// CPCB (India) AQI categories, since your dataset uses the CPCB AQI.
function getCategory(aqi) {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Satisfactory";
  if (aqi <= 200) return "Moderate";
  if (aqi <= 300) return "Poor";
  if (aqi <= 400) return "Very Poor";
  return "Severe";
}

// Short health advice, adjusted to the user's health profile.
function buildAdvice(aqi, profile = {}) {
  const advice = [];

  if (aqi > 300) {
    advice.push("Avoid outdoor activity and keep windows closed.");
  } else if (aqi > 200) {
    advice.push("Limit time outdoors and wear an N95 mask if you must go out.");
  } else {
    advice.push("Reduce long or intense outdoor activity.");
  }

  if (profile.asthma) {
    advice.push("Keep your inhaler or prescribed medicine with you.");
  }
  if (profile.elderly) {
    advice.push("Older adults should stay indoors where possible.");
  }
  if (profile.children) {
    advice.push("Keep children away from outdoor play and traffic.");
  }
  return advice;
}

// user: a user object (like your User model); aqi: predicted AQI (number)
// context: optional extra info, e.g. { place: "Dhanbad", time: "6 PM" }
function evaluateAlert(user, aqi, context = {}) {
  if (typeof aqi !== "number" || Number.isNaN(aqi)) {
    return { shouldAlert: false, reason: "Invalid AQI value" };
  }

  const prefs = user.alertPreferences || {};
  if (prefs.enabled === false) {
    return { shouldAlert: false, reason: "Alerts are turned off" };
  }

  const threshold = prefs.aqiThreshold ?? 100;
  if (aqi < threshold) {
    return { shouldAlert: false, reason: "AQI is below the user's threshold" };
  }

  const category = getCategory(aqi);
  const advice = buildAdvice(aqi, user.healthProfile);
  const where = context.place ? ` near ${context.place}` : "";
  const when = context.time ? ` around ${context.time}` : "";

  return {
    shouldAlert: true,
    aqi,
    category,
    threshold,
    title: `High AQI warning: ${category} (${Math.round(aqi)})`,
    message: `Air quality${where}${when} is predicted to be ${category} (AQI ${Math.round(aqi)}). ${advice.join(" ")}`,
    advice,
  };
}

module.exports = { getCategory, buildAdvice, evaluateAlert };
