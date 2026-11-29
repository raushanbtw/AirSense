#!/usr/bin/env python3
"""
AirSense - Milestone 2, Day 2: train and compare LSTM and GRU for 24-hour AQI forecasting.

Uses the arrays written by prepare_data.py. Trains both models with identical settings, compares
them with a persistence baseline (tomorrow = the last known AQI), evaluates with MAE and RMSE
(overall and per forecast hour) on three test sets (seen stations, never-seen stations, Patna),
draws actual-vs-predicted plots, and saves the winner in a versioned folder.

Quick smoke test first:  python train_models.py --epochs 2 --samples-per-epoch 20000 --test-max 20000 --run smoke
Full run:                python train_models.py
Needs: torch numpy pandas matplotlib
"""
import argparse
import json
import shutil
import time
from datetime import datetime
from pathlib import Path

import matplotlib
import numpy as np
import pandas as pd
import torch
import torch.nn as nn

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

BANDS = [50, 100, 200, 300, 400]  # CPCB AQI band edges (Good, Satisfactory, Moderate, Poor, Very Poor, Severe)


# ------------------------------------------------------------------ data
def get_batch(series, tf, idx, W, H, T):
    """series [S,T,F] scaled, tf [T,6]. idx = station*T + window_start. Returns x [B,W,F+6], y [B,H]."""
    s, t = idx // T, idx % T
    xi = t[:, None] + np.arange(W)
    x = np.concatenate([series[s[:, None], xi], tf[xi]], axis=2)
    y = series[s[:, None], t[:, None] + W + np.arange(H), 0]
    return torch.from_numpy(x), torch.from_numpy(y)


# ------------------------------------------------------------------ model
class Net(nn.Module):
    """Recurrent encoder + head that predicts the CHANGE from the last known AQI for the next H hours."""

    def __init__(self, kind, n_in, hidden, layers, dropout, horizon):
        super().__init__()
        rnn = nn.LSTM if kind == "lstm" else nn.GRU
        self.rnn = rnn(n_in, hidden, layers, batch_first=True, dropout=dropout if layers > 1 else 0.0)
        self.head = nn.Sequential(nn.Linear(hidden, hidden), nn.ReLU(), nn.Dropout(dropout), nn.Linear(hidden, horizon))

    def forward(self, x):
        out, _ = self.rnn(x)
        return x[:, -1, 0:1] + self.head(out[:, -1])  # channel 0 = scaled AQI


# ------------------------------------------------------------------ evaluation helpers
@torch.no_grad()
def predict(model, series, tf, idx, W, H, T, device, bs=2048):
    """Returns (pred, true) in scaled units. model=None -> persistence baseline."""
    P, Y = [], []
    if model is not None:
        model.eval()
    for i in range(0, len(idx), bs):
        x, y = get_batch(series, tf, idx[i:i + bs], W, H, T)
        if model is None:
            p = x[:, -1, 0:1].repeat(1, H)
        else:
            p = model(x.to(device)).cpu()
        P.append(p.numpy()); Y.append(y.numpy())
    return np.concatenate(P), np.concatenate(Y)


def metrics(pred, true, mean0, std0):
    """MAE/RMSE in real AQI units, overall and per horizon, plus AQI-band accuracy."""
    p = np.clip(pred * std0 + mean0, 0, 500)
    y = true * std0 + mean0
    err = p - y
    per_h_mae, per_h_rmse = np.abs(err).mean(0), np.sqrt((err ** 2).mean(0))
    band = (np.digitize(p, BANDS) == np.digitize(y, BANDS)).mean(0)
    return {
        "n_windows": int(len(p)),
        "mae": float(np.abs(err).mean()), "rmse": float(np.sqrt((err ** 2).mean())),
        "mae_by_hour": per_h_mae.round(3).tolist(), "rmse_by_hour": per_h_rmse.round(3).tolist(),
        "band_accuracy_by_hour": band.round(4).tolist(),
    }


def subsample(idx, k, rng):
    return idx if (k <= 0 or len(idx) <= k) else np.sort(rng.choice(idx, size=k, replace=False))


# ------------------------------------------------------------------ main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=str(Path.home() / "CODING/Infosys/AirSense/ml"))
    ap.add_argument("--run", default="run1")
    ap.add_argument("--hidden", type=int, default=64)
    ap.add_argument("--layers", type=int, default=2)
    ap.add_argument("--dropout", type=float, default=0.2)
    ap.add_argument("--epochs", type=int, default=25)
    ap.add_argument("--patience", type=int, default=5)
    ap.add_argument("--batch", type=int, default=512)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--samples-per-epoch", type=int, default=200_000, help="random training windows per epoch")
    ap.add_argument("--val-max", type=int, default=50_000)
    ap.add_argument("--test-max", type=int, default=150_000, help="max windows per test set (0 = all)")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    base = Path(args.base)
    prep, run_dir = base / "data/prepared", base / "models" / args.run
    run_dir.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Device: {device}")

    cfg = json.load(open(prep / "config.json"))
    sc = json.load(open(prep / "scaler.json"))
    W, H, T, F = cfg["window"], cfg["horizon"], cfg["n_hours"], cfg["n_features"]
    mean0, std0 = sc["mean"][0], sc["std"][0]
    series = np.load(prep / "series.npy")
    tf = np.load(prep / "time_feats.npy")
    raw = np.load(prep / "series_raw.npy", mmap_mode="r")
    stations = pd.read_csv(prep / "stations.csv")
    train_idx = np.load(prep / "train_idx.npy")
    val_idx = subsample(np.load(prep / "val_idx.npy"), args.val_max, rng)
    test_seen = np.load(prep / "test_idx.npy")
    test_unseen = np.load(prep / "test_unseen_idx.npy")
    patna_ids = set(stations.index[stations["is_patna"]].tolist())
    test_patna = test_seen[np.isin(test_seen // T, list(patna_ids))]
    test_sets = {
        "test_seen_stations": subsample(test_seen, args.test_max, rng),
        "test_unseen_stations": subsample(test_unseen, args.test_max, rng),
        "test_patna": subsample(test_patna, args.test_max, rng),
    }
    n_in = F + tf.shape[1]
    print(f"Train windows: {len(train_idx):,} | val (used): {len(val_idx):,} | " + " | ".join(f"{k}: {len(v):,}" for k, v in test_sets.items()))

    results, histories, models = {}, {}, {}

    # ---- persistence baseline
    print("\nBaseline: persistence")
    results["persistence"] = {}
    for name, idx in test_sets.items():
        if len(idx):
            p, y = predict(None, series, tf, idx, W, H, T, device)
            results["persistence"][name] = metrics(p, y, mean0, std0)

    # ---- LSTM and GRU
    for kind in ("lstm", "gru"):
        print(f"\n=== Training {kind.upper()} ===")
        model = Net(kind, n_in, args.hidden, args.layers, args.dropout, H).to(device)
        opt = torch.optim.Adam(model.parameters(), lr=args.lr)
        sched = torch.optim.lr_scheduler.ReduceLROnPlateau(opt, factor=0.5, patience=2)
        loss_fn = nn.HuberLoss(delta=0.5)
        best, bad, hist = np.inf, 0, []
        for ep in range(1, args.epochs + 1):
            t0 = time.time()
            model.train()
            sub = rng.choice(train_idx, size=min(args.samples_per_epoch, len(train_idx)), replace=False)
            tot, n = 0.0, 0
            for i in range(0, len(sub), args.batch):
                x, y = get_batch(series, tf, sub[i:i + args.batch], W, H, T)
                x, y = x.to(device), y.to(device)
                opt.zero_grad()
                loss = loss_fn(model(x), y)
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                opt.step()
                tot += loss.item() * len(y); n += len(y)
            p, y = predict(model, series, tf, val_idx, W, H, T, device)
            v = metrics(p, y, mean0, std0)
            sched.step(v["rmse"])
            hist.append({"epoch": ep, "train_loss": tot / n, "val_mae": v["mae"], "val_rmse": v["rmse"]})
            print(f"epoch {ep:2d}  train_loss {tot / n:.4f}  val MAE {v['mae']:.2f}  val RMSE {v['rmse']:.2f}  ({time.time() - t0:.0f}s)")
            if v["rmse"] < best - 1e-3:
                best, bad = v["rmse"], 0
                torch.save(model.state_dict(), run_dir / f"{kind}.pt")
            else:
                bad += 1
                if bad >= args.patience:
                    print("early stopping")
                    break
        model.load_state_dict(torch.load(run_dir / f"{kind}.pt", map_location=device))
        models[kind], histories[kind] = model, hist
        results[kind] = {}
        for name, idx in test_sets.items():
            if len(idx):
                p, y = predict(model, series, tf, idx, W, H, T, device)
                results[kind][name] = metrics(p, y, mean0, std0)

    # ---- comparison table and winner
    print("\n================ TEST RESULTS (AQI units) ================")
    print(f"{'model':12} {'set':22} {'MAE':>7} {'RMSE':>7} {'MAE@1h':>7} {'MAE@6h':>7} {'MAE@12h':>8} {'MAE@24h':>8}")
    for m, r in results.items():
        for name, s in r.items():
            mh = s["mae_by_hour"]
            print(f"{m:12} {name:22} {s['mae']:7.2f} {s['rmse']:7.2f} {mh[0]:7.2f} {mh[5]:7.2f} {mh[11]:8.2f} {mh[23]:8.2f}")
    winner = min(("lstm", "gru"), key=lambda k: results[k]["test_seen_stations"]["rmse"])
    print(f"\nBetter model on seen-station test RMSE: {winner.upper()}")

    # ---- save
    shutil.copy(run_dir / f"{winner}.pt", run_dir / "best.pt")
    shutil.copy(prep / "scaler.json", run_dir / "scaler.json")
    card = {
        "version": args.run, "trained_at": datetime.now().isoformat(timespec="seconds"), "best_model": winner,
        "window": W, "horizon": H, "features": sc["features"], "time_features": ["hour_sin", "hour_cos", "dow_sin", "dow_cos", "month_sin", "month_cos"],
        "hidden": args.hidden, "layers": args.layers, "dropout": args.dropout, "target": "aqi (CPCB, 24h-average style)",
        "train_period_end": cfg["train_end"], "val_period_end": cfg["val_end"],
        "test_rmse_seen": results[winner]["test_seen_stations"]["rmse"],
        "test_mae_seen": results[winner]["test_seen_stations"]["mae"],
    }
    json.dump(card, open(run_dir / "model_card.json", "w"), indent=2)
    json.dump(results, open(run_dir / "metrics.json", "w"), indent=2)
    json.dump(histories, open(run_dir / "history.json", "w"), indent=2)

    # ---- plots
    plot_dir = run_dir / "plots"
    plot_dir.mkdir(exist_ok=True)
    plt.rcParams.update({"figure.dpi": 110, "axes.grid": True, "grid.alpha": 0.3})
    # training curves
    plt.figure(figsize=(7, 4))
    for k, h in histories.items():
        plt.plot([e["epoch"] for e in h], [e["val_rmse"] for e in h], marker="o", label=k.upper())
    plt.xlabel("epoch"); plt.ylabel("validation RMSE (AQI)"); plt.title("Training curves"); plt.legend()
    plt.tight_layout(); plt.savefig(plot_dir / "1_training_curves.png"); plt.close()
    # error vs forecast hour
    plt.figure(figsize=(7, 4))
    for m in ("persistence", "lstm", "gru"):
        if "test_seen_stations" in results[m]:
            plt.plot(range(1, H + 1), results[m]["test_seen_stations"]["rmse_by_hour"], label=m)
    plt.xlabel("hours ahead"); plt.ylabel("RMSE (AQI)"); plt.title("Forecast error by horizon (test, seen stations)"); plt.legend()
    plt.tight_layout(); plt.savefig(plot_dir / "2_error_by_horizon.png"); plt.close()
    # actual vs predicted for the best-covered Patna station
    pat = stations[stations["is_patna"]]
    if len(pat) and len(test_patna):
        st = int(pat.loc[pat["coverage"].idxmax(), "index"])
        sel = np.sort(test_seen[(test_seen // T) == st])[-24 * 14:]
        if len(sel):
            fig, axes = plt.subplots(2, 1, figsize=(10, 7), sharex=False)
            for ax, h in zip(axes, (6, 24)):
                t_target = pd.Timestamp(cfg["start_time_ist"]) + pd.to_timedelta((sel % T) + W + h - 1, unit="h")
                ax.plot(t_target, raw[st, (sel % T) + W + h - 1, 0], color="black", lw=1.5, label="actual")
                for m, col in (("lstm", "#4c78a8"), ("gru", "#e45756")):
                    p, _ = predict(models[m], series, tf, sel, W, H, T, device)
                    ax.plot(t_target, np.clip(p[:, h - 1] * std0 + mean0, 0, 500), color=col, lw=1, label=f"{m.upper()} ({h}h ahead)")
                p0, _ = predict(None, series, tf, sel, W, H, T, device)
                ax.plot(t_target, p0[:, h - 1] * std0 + mean0, color="gray", ls=":", lw=1, label="persistence")
                ax.set_ylabel("AQI"); ax.set_title(f"{stations.loc[st, 'station_name']} - forecast made {h}h ahead"); ax.legend(fontsize=8)
            plt.tight_layout(); plt.savefig(plot_dir / "3_actual_vs_predicted_patna.png"); plt.close()
    print(f"\nSaved models, metrics, model_card.json and plots to {run_dir}")


if __name__ == "__main__":
    main()
