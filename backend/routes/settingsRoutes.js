const express = require("express");
const mongoose = require("mongoose");
const User = require("../models/User");

const router = express.Router();
const FIELDS = "name email age healthProfile alertPreferences";

router.get("/:userId", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.userId)) {
      return res.status(400).json({ error: "Invalid user id" });
    }
    const user = await User.findById(req.params.userId).select(FIELDS);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(user);
  } catch (e) { next(e); }
});

router.put("/:userId", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.userId)) {
      return res.status(400).json({ error: "Invalid user id" });
    }
    const { name, age, healthProfile, alertPreferences } = req.body;
    const set = {};

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) return res.status(400).json({ error: "Name cannot be empty" });
      set.name = name.trim();
    }
    if (age !== undefined && age !== null && age !== "") {
      const a = Number(age);
      if (!Number.isInteger(a) || a < 1 || a > 120) return res.status(400).json({ error: "Age must be between 1 and 120" });
      set.age = a;
    }
    for (const key of ["asthma", "elderly", "children"]) {
      if (typeof healthProfile?.[key] === "boolean") set[`healthProfile.${key}`] = healthProfile[key];
    }
    for (const key of ["enabled", "pushEnabled"]) {
      if (typeof alertPreferences?.[key] === "boolean") set[`alertPreferences.${key}`] = alertPreferences[key];
    }
    if (alertPreferences?.aqiThreshold !== undefined) {
      const t = Number(alertPreferences.aqiThreshold);
      if (!Number.isFinite(t) || t < 0 || t > 500) {
        return res.status(400).json({ error: "Threshold must be between 0 and 500" });
      }
      set["alertPreferences.aqiThreshold"] = t;
    }

    const user = await User.findByIdAndUpdate(req.params.userId, { $set: set }, { new: true, runValidators: true }).select(FIELDS);
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json(user);
  } catch (e) { next(e); }
});

module.exports = router;
