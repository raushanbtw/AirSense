const express = require("express");
const router = express.Router();
const ML = process.env.ML_SERVICE_URL || "http://127.0.0.1:8000";

async function forward(res, path, options = {}) {
  try {
    const r = await fetch(`${ML}${path}`, { ...options, signal: AbortSignal.timeout(60000) });
    res.status(r.status).json(await r.json().catch(() => ({})));
  } catch {
    res.status(502).json({ detail: "ML service unavailable" });
  }
}

router.get("/history", (req, res) => forward(res, `/api/v1/history?${new URLSearchParams(req.query)}`));
router.get("/forecast", (req, res) => forward(res, `/api/v1/forecast?${new URLSearchParams(req.query)}`));
router.get("/estimate", (req, res) => forward(res, `/api/v1/aqi/estimate?${new URLSearchParams(req.query)}`));
router.get("/health-impact", (req, res) => forward(res, `/api/v1/health-impact?${new URLSearchParams(req.query)}`));
router.post("/routes/compare", express.json(), (req, res) =>
  forward(res, "/api/v1/routes/compare", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req.body),
  }));

module.exports = router;