#!/usr/bin/env python3
"""
AirSense - Day 3 prep: turn station_coordinate_match_candidates.csv into one trusted
coordinate per station, with a confidence label, and report how many of the kept
stations are covered.

Run from the ml folder:   python match_coordinates.py
Writes: data/prepared/station_coords.csv   (confident matches, used by IDW/Kriging)
        reports/coords_needing_review.csv  (weak or conflicting matches to check by hand)
"""
import argparse
from pathlib import Path

import numpy as np
import pandas as pd


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(lon2 - lon1) / 2) ** 2
    return 2 * r * np.arcsin(np.sqrt(a))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=str(Path.home() / "CODING/Infosys/AirSense/ml"))
    ap.add_argument("--cand", default=None)
    ap.add_argument("--high", type=float, default=0.95, help="name similarity for HIGH confidence")
    ap.add_argument("--medium", type=float, default=0.80, help="name similarity for MEDIUM confidence")
    ap.add_argument("--conflict-km", type=float, default=2.0)
    args = ap.parse_args()
    base = Path(args.base)
    cand = pd.read_csv(args.cand or base / "reports/station_coordinate_match_candidates.csv")
    stations = pd.read_csv(base / "data/prepared/stations.csv")

    cand = cand.dropna(subset=["latitude", "longitude"]).copy()
    cand["city_match"] = cand["city_match"].astype(str).str.lower().eq("true")
    inside = cand["latitude"].between(6, 38) & cand["longitude"].between(68, 98)  # India bounding box
    print(f"Candidate rows: {len(cand):,} | outside India bounds (dropped): {int((~inside).sum())}")
    cand = cand[inside]

    rows = []
    for sid, g in cand.groupby("historical_station_id"):
        g = g.sort_values(["combined_score", "name_similarity"], ascending=False)
        top = g.iloc[0]
        close = g[g["name_similarity"] >= top["name_similarity"] - 0.02]  # near-identical names
        spread = 0.0
        if len(close) > 1:
            spread = float(max(haversine_km(top["latitude"], top["longitude"], r.latitude, r.longitude)
                               for r in close.itertuples()))
        resolved = False
        if spread > args.conflict_km:
            # same station name, records at different places: prefer the CPCB record when there is exactly one
            # (in the checked Delhi cases the caaqm records were several km off the real station)
            cpcb = close[close["provider"].astype(str).str.upper() == "CPCB"]
            if len(cpcb) == 1:
                top, resolved = cpcb.iloc[0], True
        if top["name_similarity"] >= args.high and top["city_match"]:
            conf = "high"
        elif top["name_similarity"] >= args.medium and top["city_match"]:
            conf = "medium"
        else:
            conf = "low"
        if spread > args.conflict_km and not resolved:
            conf = "conflict"
        rows.append({
            "station_id": sid, "matched_name": top["openaq_station_name"], "latitude": top["latitude"],
            "longitude": top["longitude"], "provider": top["provider"], "name_similarity": top["name_similarity"],
            "city_match": top["city_match"], "confidence": conf, "candidate_spread_km": round(spread, 2),
            "resolved_by_provider": resolved,
        })
    best = pd.DataFrame(rows)

    merged = stations.merge(best, on="station_id", how="left")
    merged["confidence"] = merged["confidence"].fillna("no_candidate")
    print("\nConfidence of the match for the stations we kept:")
    print(merged["confidence"].value_counts().to_string())
    good = merged[merged["confidence"].isin(["high", "medium"])].copy()
    print(f"\nUsable (high + medium): {len(good)} of {len(merged)} | resolved by preferring CPCB: {int(good['resolved_by_provider'].sum())}")
    pat = merged[merged["is_patna"]]
    print(f"Patna stations: {len(pat)} | usable: {int(pat['confidence'].isin(['high', 'medium']).sum())}")
    bih = merged[merged["state_name"].str.lower().eq("bihar")]
    print(f"Bihar stations: {len(bih)} | usable: {int(bih['confidence'].isin(['high', 'medium']).sum())}")

    # stations on exactly the same point (same sensor listed under two IDs): Day 3 must treat them as one
    key = good["latitude"].round(6).astype(str) + "," + good["longitude"].round(6).astype(str)
    good["twin_group"] = key.map({k: i for i, k in enumerate(pd.unique(key))})
    print(f"Stations sharing exactly the same coordinates as another station: {int(key.duplicated(keep=False).sum())}")

    out_cols = ["index", "station_id", "station_name", "city_name", "state_name", "latitude", "longitude",
                "confidence", "name_similarity", "resolved_by_provider", "twin_group", "group", "is_patna"]
    good[out_cols].to_csv(base / "data/prepared/station_coords.csv", index=False)
    review = merged[~merged["confidence"].isin(["high", "medium"])]
    (base / "reports").mkdir(exist_ok=True)
    review[["station_id", "station_name", "city_name", "state_name", "matched_name", "latitude", "longitude",
            "name_similarity", "city_match", "confidence", "candidate_spread_km"]].to_csv(
        base / "reports/coords_needing_review.csv", index=False)
    print(f"\nSaved {len(good)} stations -> data/prepared/station_coords.csv")
    print(f"Saved {len(review)} stations to check -> reports/coords_needing_review.csv")
    if len(review):
        print("\nExamples needing review:")
        print(review[["station_name", "matched_name", "name_similarity", "confidence"]].head(8).to_string(index=False))


if __name__ == "__main__":
    main()
