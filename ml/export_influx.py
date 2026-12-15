import os
from pathlib import Path
import pandas as pd
from dotenv import load_dotenv
from influxdb_client import InfluxDBClient


def hourly_aqi(days=90):
    load_dotenv(Path(__file__).resolve().parent.parent / "backend/.env")
    c = InfluxDBClient(url=os.environ["INFLUX_URL"], token=os.environ["INFLUX_TOKEN"], org=os.environ["INFLUX_ORG"])
    flux = f'''from(bucket: "{os.environ["INFLUX_BUCKET"]}")
      |> range(start: -{days}d)
      |> filter(fn: (r) => r._measurement == "air_quality" and r.source == "waqi"
           and r.pollutant == "aqi" and r._field == "value")
      |> keep(columns: ["_time", "_value", "location_key"])'''
    df = c.query_api().query_data_frame(flux)
    if isinstance(df, list):
        df = pd.concat(df) if df else pd.DataFrame()
    if df.empty:
        return pd.DataFrame()
    df["t"] = pd.to_datetime(df["_time"]).dt.tz_convert("Asia/Kolkata").dt.floor("h").dt.tz_localize(None)
    p = df.pivot_table(index="t", columns="location_key", values="_value", aggfunc="mean")
    return p.reindex(pd.date_range(p.index.min(), p.index.max(), freq="h"))