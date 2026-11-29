"""Model version management: list, promote, load. Layout: models/<version>/{best.pt, scaler.json, model_card.json, metrics.json}; models/CURRENT names the active version."""
import argparse
import json
from datetime import datetime
from pathlib import Path

DEFAULT_BASE = Path.home() / "CODING/Infosys/AirSense/ml"


def _dir(base):
    return Path(base) / "models"


def list_versions(base=DEFAULT_BASE):
    out = []
    for d in sorted(_dir(base).glob("*/model_card.json")):
        card = json.load(open(d))
        if d.parent.name == "smoke":
            continue
        out.append({"version": d.parent.name, **{k: card.get(k) for k in ("trained_at", "best_model", "test_rmse_seen", "test_mae_seen")}})
    return out


def current_version(base=DEFAULT_BASE):
    f = _dir(base) / "CURRENT"
    if f.exists():
        return f.read_text().strip()
    vs = list_versions(base)
    return min(vs, key=lambda v: v["test_rmse_seen"])["version"] if vs else None


def promote(version, base=DEFAULT_BASE, reason="manual"):
    d = _dir(base) / version
    if not (d / "best.pt").exists():
        raise FileNotFoundError(f"{version} has no best.pt")
    prev = current_version(base)
    (_dir(base) / "CURRENT").write_text(version)
    with open(_dir(base) / "registry_log.jsonl", "a") as fh:
        fh.write(json.dumps({"time": datetime.now().isoformat(timespec="seconds"), "from": prev, "to": version, "reason": reason}) + "\n")
    return version


def load(version=None, base=DEFAULT_BASE, device="cpu"):
    """Load a model bundle: {'version', 'card', 'scaler', 'predict_fn'}; predict_fn(x[1,W,F+6] float32) -> scaled forecast [H]."""
    import numpy as np
    import torch
    from train_models import Net
    version = version or current_version(base)
    d = _dir(base) / version
    card, scaler = json.load(open(d / "model_card.json")), json.load(open(d / "scaler.json"))
    net = Net(card["best_model"], len(scaler["features"]) + 6, card["hidden"], card["layers"], card["dropout"], card["horizon"])
    net.load_state_dict(torch.load(d / "best.pt", map_location=device))
    net.eval().to(device)

    @torch.no_grad()
    def predict_fn(x):
        return net(torch.from_numpy(np.asarray(x, dtype=np.float32)).to(device)).cpu().numpy()[0]

    return {"version": version, "card": card, "scaler": scaler, "predict_fn": predict_fn}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["list", "current", "promote"])
    ap.add_argument("version", nargs="?")
    ap.add_argument("--base", default=str(DEFAULT_BASE))
    a = ap.parse_args()
    if a.cmd == "list":
        for v in list_versions(a.base):
            print(v)
    elif a.cmd == "current":
        print(current_version(a.base))
    else:
        print("promoted", promote(a.version, a.base))
