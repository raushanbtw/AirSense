const express = require("express");
const mongoose = require("mongoose");
const Alert = require("../models/Alert");
const User = require("../models/User");
const PushSubscription = require("../models/PushSubscription");
const { createAlertIfNeeded, createTestAlert } = require("../services/alertService");

const router = express.Router();
const validId = (id) => mongoose.isValidObjectId(id);

// Every route below needs ?userId=... (or userId in the JSON body)
function needUser(req, res, next) {
  const userId = req.query.userId || req.body?.userId;
  if (!validId(userId)) return res.status(400).json({ error: "A valid userId is required" });
  req.userId = userId;
  next();
}

// ---------- Push registration ----------
router.get("/push/public-key", (req, res) => {
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY || null });
});

router.post("/push/subscribe", needUser, async (req, res, next) => {
  try {
    const sub = req.body.subscription;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
      return res.status(400).json({ error: "Invalid push subscription" });
    }
    await PushSubscription.findOneAndUpdate(
      { endpoint: sub.endpoint },
      {
        user: req.userId,
        endpoint: sub.endpoint,
        keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
        userAgent: req.get("user-agent") || "",
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.status(201).json({ subscribed: true });
  } catch (e) { next(e); }
});

router.post("/push/unsubscribe", needUser, async (req, res, next) => {
  try {
    await PushSubscription.deleteOne({ endpoint: req.body.endpoint, user: req.userId });
    res.json({ subscribed: false });
  } catch (e) { next(e); }
});

// ---------- Creating alerts ----------
// Used by the forecast / route features: body { userId, aqi, place, time, forecastTime, source }
router.post("/check", needUser, async (req, res, next) => {
  try {
    const aqi = Number(req.body.aqi);
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    const { place, time, forecastTime, source } = req.body;
    res.json(await createAlertIfNeeded(user, aqi, { place, time, forecastTime, source }));
  } catch (e) { next(e); }
});

router.post("/test", needUser, async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.status(201).json(await createTestAlert(user));
  } catch (e) { next(e); }
});

// ---------- Reading alerts ----------
router.get("/unread-count", needUser, async (req, res, next) => {
  try {
    const unread = await Alert.countDocuments({
      user: req.userId, read: { $ne: true }, dismissed: { $ne: true },
    });
    res.json({ unread });
  } catch (e) { next(e); }
});

// status=active -> Alerts page, status=history -> History page
router.get("/", needUser, async (req, res, next) => {
  try {
    const { status = "active", category } = req.query;
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const page = Math.max(parseInt(req.query.page) || 1, 1);

    const filter = { user: req.userId };
    if (status === "active") filter.dismissed = { $ne: true };
    if (category) filter.category = category;

    const [alerts, total, unread] = await Promise.all([
      Alert.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Alert.countDocuments(filter),
      Alert.countDocuments({ user: req.userId, read: { $ne: true }, dismissed: { $ne: true } }),
    ]);
    res.json({ alerts, total, page, pages: Math.max(Math.ceil(total / limit), 1), unread });
  } catch (e) { next(e); }
});

// ---------- Changing alerts ----------
router.patch("/read-all", needUser, async (req, res, next) => {
  try {
    const r = await Alert.updateMany({ user: req.userId, read: { $ne: true } }, { read: true });
    res.json({ updated: r.modifiedCount });
  } catch (e) { next(e); }
});

router.delete("/history", needUser, async (req, res, next) => {
  try {
    const r = await Alert.deleteMany({ user: req.userId });
    res.json({ deleted: r.deletedCount });
  } catch (e) { next(e); }
});

router.patch("/:id/read", needUser, async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid alert id" });
    const alert = await Alert.findOneAndUpdate(
      { _id: req.params.id, user: req.userId }, { read: true }, { new: true }
    );
    if (!alert) return res.status(404).json({ error: "Alert not found" });
    res.json(alert);
  } catch (e) { next(e); }
});

router.patch("/:id/dismiss", needUser, async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid alert id" });
    const alert = await Alert.findOneAndUpdate(
      { _id: req.params.id, user: req.userId }, { dismissed: true, read: true }, { new: true }
    );
    if (!alert) return res.status(404).json({ error: "Alert not found" });
    res.json(alert);
  } catch (e) { next(e); }
});

router.delete("/:id", needUser, async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid alert id" });
    const r = await Alert.deleteOne({ _id: req.params.id, user: req.userId });
    if (r.deletedCount === 0) return res.status(404).json({ error: "Alert not found" });
    res.json({ deleted: 1 });
  } catch (e) { next(e); }
});

module.exports = router;
