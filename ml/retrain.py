#!/usr/bin/env python3
"""
Weekly retraining with version management.
  python retrain.py                 # prepare data -> train a new version -> promote only if it beats the current model
  python retrain.py --skip-prepare  # reuse the existing prepared data
Both models are scored on the SAME new test windows. Every run is logged to models/retrain_log.jsonl.
Cron (Sundays 03:00):  0 3 * * 0  cd ~/CODING/Infosys/AirSense/ml && .venv/bin/python retrain.py >> retrain.log 2>&1
"""
import argparse
import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import numpy as np

import registry


def eval_version(version, base, n=100_000, seed=7):
    import torch
    from train_models import Net, metrics, predict
    prep = Path(base) / "data/prepared"
    cfg, new_sc = json.load(open(prep / "config.json")), json.load(open(prep / "scaler.json"))
    d = Path(base) / "models" / version
    card, sc = json.load(open(d / "model_card.json")), json.load(open(d / "scaler.json"))
    series, tf = np.load(prep / "series.npy"), np.load(prep / "time_feats.npy")
    a = np.array(new_sc["std"]) / np.array(sc["std"])
    b = (np.array(new_sc["mean"]) - np.array(sc["mean"])) / np.array(sc["std"])
    series = (series * a + b).astype(np.float32)  # re-express the new data in THIS model's scaling
    idx = np.load(prep / "test_idx.npy")
    idx = np.sort(np.random.default_rng(seed).choice(idx, size=min(n, len(idx)), replace=False))
    dev = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    net = Net(card["best_model"], len(sc["features"]) + 6, card["hidden"], card["layers"], card["dropout"], card["horizon"]).to(dev)
    net.load_state_dict(torch.load(d / "best.pt", map_location=dev))
    p, y = predict(net, series, tf, idx, cfg["window"], cfg["horizon"], cfg["n_hours"], dev)
    return metrics(p, y, sc["mean"][0], sc["std"][0])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=str(registry.DEFAULT_BASE))
    ap.add_argument("--skip-prepare", action="store_true")
    ap.add_argument("--min-gain", type=float, default=0.01, help="new model must cut RMSE by at least this fraction")
    ap.add_argument("train_args", nargs=argparse.REMAINDER, help="extra arguments for train_models.py, e.g. -- --epochs 40")
    a = ap.parse_args()
    base = Path(a.base)
    version = "v" + datetime.now().strftime("%Y%m%d")
    n = 1
    while (base / "models" / version).exists():
        n += 1
        version = f"v{datetime.now():%Y%m%d}-{n}"
    extra = [x for x in a.train_args if x != "--"]

    if not a.skip_prepare:
        subprocess.run([sys.executable, str(base / "prepare_data.py"), "--base", str(base)], check=True)
    subprocess.run([sys.executable, str(base / "train_models.py"), "--base", str(base), "--run", version, *extra], check=True)

    cur = registry.current_version(base)
    new = eval_version(version, base)
    entry = {"time": datetime.now().isoformat(timespec="seconds"), "new_version": version, "new_rmse": round(new["rmse"], 3), "new_mae": round(new["mae"], 3),
             "current_version": cur}
    if cur is None:
        entry.update(promoted=True, reason="no previous model")
    else:
        old = eval_version(cur, base)
        entry.update(current_rmse=round(old["rmse"], 3), current_mae=round(old["mae"], 3))
        entry["promoted"] = new["rmse"] < old["rmse"] * (1 - a.min_gain)
        entry["reason"] = "new model beats current on the same test windows" if entry["promoted"] else "kept current model: no meaningful improvement"
    if entry["promoted"]:
        registry.promote(version, base, reason="retrain: " + entry["reason"])
    with open(base / "models" / "retrain_log.jsonl", "a") as fh:
        fh.write(json.dumps(entry) + "\n")
    print(json.dumps(entry, indent=2))
    if entry["promoted"]:
        print("Restart the API (or call POST /api/v1/models/promote) so it loads the new version.")


if __name__ == "__main__":
    main()
