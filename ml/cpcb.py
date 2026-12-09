"""CPCB AQI sub-indices from pollutant concentrations (ug/m3; CO in mg/m3). Checked against the sub-index columns of the training data."""
import numpy as np
import pandas as pd

AQI_POINTS = [0, 50, 100, 200, 300, 400, 500]
BREAKPOINTS = {
    "pm25": [0, 30, 60, 90, 120, 250, 380],
    "pm10": [0, 50, 100, 250, 350, 430, 510],
    "no2": [0, 40, 80, 180, 280, 400, 500],
    "so2": [0, 40, 80, 380, 800, 1600, 2000],
    "o3": [0, 50, 100, 168, 208, 748, 1000],
    "co": [0, 1, 2, 10, 17, 34, 50],
    "nh3": [0, 200, 400, 800, 1200, 1800, 2400],
}


def subindex(pollutant, conc):
    """Sub-index for one pollutant (array-like). NaN stays NaN; values above the top breakpoint cap at 500."""
    return np.interp(np.asarray(conc, dtype=float), BREAKPOINTS[pollutant], AQI_POINTS)


def aqi_from_averages(avg):
    """avg: DataFrame with columns among BREAKPOINTS (24-h averages; CO/O3 8-h). AQI = highest sub-index; needs PM2.5 or PM10."""
    sub = pd.DataFrame({p: subindex(p, avg[p]) for p in avg.columns if p in BREAKPOINTS}, index=avg.index)
    aqi = sub.max(axis=1, skipna=True)
    pm_cols = [c for c in ("pm25", "pm10") if c in sub.columns]
    return aqi.where(sub[pm_cols].notna().any(axis=1)) if pm_cols else aqi * np.nan
