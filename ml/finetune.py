#!/usr/bin/env python3
"""Daily: fine-tune CURRENT on observed AQI + 2022-24 replay; promote only if better on the latest observed days."""
import argparse, json, shutil
from datetime import datetime
from pathlib import Path
import numpy as np, torch, torch.nn as nn
import registry
from export_influx import hourly_aqi
from forecaster import fill_short_gaps, time_features
from train_models import Net, get_batch, predict, metrics


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=str(registry.DEFAULT_BASE))
    ap.add_argument("--days", type=int, default=90)
    ap.add_argument("--epochs", type=int, default=8)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--bs", type=int, default=128)
    ap.add_argument("--min-gain", type=float, default=0.02)
    a = ap.parse_args()
    base = Path(a.base)
    dev = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    rng = np.random.default_rng(1)

    cur = registry.current_version(base)
    d = base / "models" / cur
    card, sc = json.load(open(d / "model_card.json")), json.load(open(d / "scaler.json"))
    W, H, F = card["window"], card["horizon"], len(sc["features"])
    mean0, std0 = sc["mean"][0], sc["std"][0]

    # ---- observed data -> [S,T,F] in THIS model's scaling (non-AQI features = mean = 0)
    df = hourly_aqi(a.days)
    if df.empty or len(df) < 24 * 7:
        return print("Not enough observed data yet (need ~7+ days). Skipping.")
    raw = df.to_numpy(float).T
    raw[(raw < 0) | (raw > 500)] = np.nan
    raw = np.stack([fill_short_gaps(r, 6) for r in raw])
    S, T = raw.shape
    Xs = np.zeros((S, T, F), np.float32)
    Xs[:, :, 0] = (raw - mean0) / std0
    tf = time_features(df.index)

    L = W + H
    cs = np.concatenate([np.zeros((S, 1), int), np.cumsum(np.isnan(raw), 1)], 1)
    s, t = np.nonzero((cs[:, L:] - cs[:, :-L]) == 0)
    idx, te = s.astype(np.int64) * T + t, t + L - 1
    tr_live, va = idx[te < T - 72], idx[te >= T - 72]
    if len(tr_live) < 100 or len(va) < 24:
        return print("Too few continuous windows yet. Skipping.")

    # ---- replay (2022-24), re-expressed in this model's scaling
    prep = base / "data/prepared"
    cfg, psc = json.load(open(prep / "config.json")), json.load(open(prep / "scaler.json"))
    rep, rtf, Tr = np.load(prep / "series.npy", mmap_mode="r"), np.load(prep / "time_feats.npy"), cfg["n_hours"]
    train_idx = np.load(prep / "train_idx.npy")
    A = torch.tensor(np.array(psc["std"]) / np.array(sc["std"]), dtype=torch.float32)
    B = torch.tensor((np.array(psc["mean"]) - np.array(sc["mean"])) / np.array(sc["std"]), dtype=torch.float32)

    def replay(i):
        x, y = get_batch(rep, rtf, i, W, H, Tr)
        x[:, :, :F] = x[:, :, :F] * A + B
        return x, y * A[0] + B[0]

    def load_net():
        n = Net(card["best_model"], F + 6, card["hidden"], card["layers"], card["dropout"], H).to(dev)
        n.load_state_dict(torch.load(d / "best.pt", map_location=dev))
        return n

    def val_mae(m):
        p, y = predict(m, Xs, tf, va, W, H, T, dev)
        return metrics(p, y, mean0, std0)["mae"]

    old, new = load_net(), load_net()
    old_mae = val_mae(old)
    opt, loss_fn = torch.optim.Adam(new.parameters(), lr=a.lr), nn.HuberLoss(delta=0.5)
    best_mae, best_state = old_mae, None
    for ep in range(a.epochs):
        new.train()
        for i in range(0, len(tr_live), a.bs):
            li = rng.permutation(tr_live)[i:i + a.bs] if False else tr_live[rng.integers(0, len(tr_live), a.bs)]
            x1, y1 = get_batch(Xs, tf, li, W, H, T)
            x2, y2 = replay(rng.choice(train_idx, size=len(li)))
            x, y = torch.cat([x1, x2]).to(dev), torch.cat([y1, y2]).to(dev)
            opt.zero_grad(); loss_fn(new(x), y).backward()
            nn.utils.clip_grad_norm_(new.parameters(), 1.0); opt.step()
        m = val_mae(new)
        print(f"epoch {ep + 1}  observed-val MAE {m:.2f}  (current model {old_mae:.2f})")
        if m < best_mae:
            best_mae, best_state = m, {k: v.clone() for k, v in new.state_dict().items()}

    entry = {"time": datetime.now().isoformat(timespec="seconds"), "type": "finetune", "from": cur,
             "current_live_mae": round(old_mae, 2), "new_live_mae": round(best_mae, 2)}
    entry["promoted"] = best_state is not None and best_mae < old_mae * (1 - a.min_gain)
    if entry["promoted"]:
        ver = "ft" + datetime.now().strftime("%Y%m%d-%H%M")
        vd = base / "models" / ver; vd.mkdir()
        torch.save(best_state, vd / "best.pt")
        shutil.copy(d / "scaler.json", vd / "scaler.json")
        json.dump({**card, "version": ver, "trained_at": entry["time"], "finetuned_from": cur, "live_val_mae": best_mae},
                  open(vd / "model_card.json", "w"), indent=2)
        registry.promote(ver, base, reason="daily finetune on observed data")
        entry["new_version"] = ver
    with open(base / "models" / "retrain_log.jsonl", "a") as fh:
        fh.write(json.dumps(entry) + "\n")
    print(json.dumps(entry, indent=2))


if __name__ == "__main__":
    main()