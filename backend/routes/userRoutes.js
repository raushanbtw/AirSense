const express = require("express");
const mongoose = require("mongoose");
const { body, validationResult } = require("express-validator");
const bcrypt = require("bcryptjs");
const User = require("../models/User");

const router = express.Router();

const userRules = [
  body("name").trim().notEmpty().withMessage("Name is required"),
  body("email").isEmail().withMessage("A valid email is required"),
  body("age")
    .optional({ nullable: true })
    .isInt({ min: 1, max: 120 })
    .withMessage("Age must be between 1 and 120"),
  body("alertPreferences.aqiThreshold")
    .optional()
    .isInt({ min: 0, max: 500 })
    .withMessage("AQI threshold must be between 0 and 500"),
];

const passwordRule = body("password")
  .isLength({ min: 6 })
  .withMessage("Password must be at least 6 characters");

// Copy only the fields we allow. The password is handled separately, never here.
function allowedFields(b) {
  const f = { name: b.name, email: b.email };
  if (b.healthProfile) {
    f["healthProfile.asthma"] = Boolean(b.healthProfile.asthma);
    f["healthProfile.elderly"] = Boolean(b.healthProfile.elderly);
    f["healthProfile.children"] = Boolean(b.healthProfile.children);
  }
  if (b.alertPreferences?.enabled !== undefined) {
    f["alertPreferences.enabled"] = b.alertPreferences.enabled !== false;
  }
  if (b.alertPreferences?.aqiThreshold !== undefined) {
    f["alertPreferences.aqiThreshold"] = Number(b.alertPreferences.aqiThreshold);
  }
  if (b.age !== undefined && b.age !== null && b.age !== "") {
    f.age = Number(b.age);
  }
  return f;
}

function handleSaveError(error, res) {
  if (error.code === 11000) {
    return res.status(409).json({ error: "A user with this email already exists" });
  }
  if (error.name === "ValidationError") {
    return res.status(400).json({ error: error.message });
  }
  console.error(error);
  return res.status(500).json({ error: "Server error" });
}

// Register a new user (password required)
router.post("/", [...userRules, passwordRule], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  try {
    const user = new User();
    user.set(allowedFields(req.body));
    user.password = await bcrypt.hash(req.body.password, 10);
    await user.save();
    res.status(201).json(user);
  } catch (error) {
    handleSaveError(error, res);
  }
});

// Sign in with email + password
router.post(
  "/login",
  [body("email").isEmail().withMessage("A valid email is required"), body("password").notEmpty().withMessage("Password is required")],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const email = String(req.body.email).trim().toLowerCase();
      const user = await User.findOne({ email }).select("+password");
      const ok = user?.password && (await bcrypt.compare(req.body.password, user.password));
      if (!ok) {
        return res.status(401).json({ error: "Invalid email or password" });
      }
      res.json(user); // toJSON removes the password
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Server error" });
    }
  }
);

// Change password
router.put(
  "/:id/password",
  [
    body("currentPassword").notEmpty().withMessage("Current password is required"),
    body("newPassword").isLength({ min: 6 }).withMessage("New password must be at least 6 characters"),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid user ID" });

    try {
      const user = await User.findById(req.params.id).select("+password");
      const ok = user?.password && (await bcrypt.compare(req.body.currentPassword, user.password));
      if (!ok) return res.status(401).json({ error: "Current password is wrong" });
      user.password = await bcrypt.hash(req.body.newPassword, 10);
      await user.save();
      res.json({ message: "Password changed" });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Server error" });
    }
  }
);

// Get one user by ID
router.get("/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: "Invalid user ID" });
  }

  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    res.json(user);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Server error" });
  }
});

// Update a user (password is not changed here)
router.put("/:id", userRules, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: "Invalid user ID" });
  }

  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }

  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const fields = allowedFields(req.body);
    user.set(fields);
    if (fields.age === undefined) user.age = undefined;

    await user.save();
    res.json(user);
  } catch (error) {
    handleSaveError(error, res);
  }
});
router.delete("/:id", [body("password").notEmpty()], async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid user ID" });
  try {
    const user = await User.findById(req.params.id).select("+password");
    const ok = user?.password && (await bcrypt.compare(req.body.password || "", user.password));
    if (!ok) return res.status(401).json({ error: "Password is wrong" });
    await user.deleteOne();
    res.json({ message: "Account deleted" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Server error" });
  }
});

module.exports = router;