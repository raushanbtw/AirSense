const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const mongoose = require("mongoose");
const User = require("../models/User");
const { createAlertIfNeeded } = require("../services/alertService");

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log("MongoDB connected");

  const user = await User.findOne();
  if (!user) {
    console.log("No user found. Create one first (POST /api/users), then run this again.");
    return;
  }
  // Use a low threshold for the test so the alert triggers
  user.alertPreferences.aqiThreshold = 100;

  console.log("\nFirst run (expect created: true):");
  const first = await createAlertIfNeeded(user, 240, { place: "Dhanbad", time: "6 PM" });
  console.log({ created: first.created, reason: first.reason, title: first.alert?.title });

  console.log("\nSecond run, same alert (expect created: false, duplicate):");
  const second = await createAlertIfNeeded(user, 240, { place: "Dhanbad", time: "6 PM" });
  console.log({ created: second.created, reason: second.reason });
}

main()
  .catch((e) => console.error("Error:", e.message))
  .finally(() => mongoose.disconnect());
