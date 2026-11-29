"""CPCB AQI categories and health-impact advice."""
import math

BANDS = [  # (upper AQI, category, colour, CPCB health-impact statement)
    (50, "Good", "#00b050", "Minimal impact."),
    (100, "Satisfactory", "#92d050", "Minor breathing discomfort to sensitive people."),
    (200, "Moderate", "#ffd600", "Breathing discomfort to people with lung or heart disease, children and older adults."),
    (300, "Poor", "#ff9900", "Breathing discomfort to most people on prolonged exposure."),
    (400, "Very Poor", "#e53935", "Respiratory illness on prolonged exposure."),
    (500, "Severe", "#8b0000", "Affects healthy people and seriously affects those with existing diseases."),
]
ADVICE = [
    "Normal outdoor activity is fine.",
    "Sensitive people should consider shorter outdoor exertion.",
    "Sensitive groups should limit outdoor exertion; others should reduce prolonged heavy exertion.",
    "Avoid prolonged outdoor exertion; sensitive groups should stay indoors; wear a well-fitted N95/FFP2 mask outdoors.",
    "Avoid outdoor activity, keep windows closed, and use an N95/FFP2 mask if you must go out.",
    "Stay indoors and avoid all outdoor exertion; seek medical advice if you have symptoms.",
]
GROUPS = ("asthma", "heart_disease", "elderly", "child", "pregnant")


def band_index(aqi):
    if aqi is None or (isinstance(aqi, float) and math.isnan(aqi)):
        raise ValueError("AQI is missing")
    for i, (hi, *_rest) in enumerate(BANDS):
        if aqi <= hi:
            return i
    return len(BANDS) - 1


def classify(aqi):
    i = band_index(aqi)
    _, cat, colour, impact = BANDS[i]
    return {"aqi": round(float(aqi)), "category": cat, "color": colour, "health_impact": impact}


def advisory(aqi, profile=None):
    """Classification plus advice. Sensitive profiles are advised one band more cautiously (rule of thumb, not medical advice)."""
    profile = profile or {}
    groups = [g for g in GROUPS if profile.get(g)]
    i = band_index(aqi)
    eff = min(i + 1, len(BANDS) - 1) if (groups and i >= 1) else i
    out = classify(aqi)
    out.update({"advice": ADVICE[eff], "profile_groups": groups, "adjusted_for_profile": eff != i})
    return out
