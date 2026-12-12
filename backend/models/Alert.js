const mongoose = require("mongoose");

const alertSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    aqi: { type: Number, required: true },
    category: { type: String, required: true },
    advice: [{ type: String }],
    place: { type: String, default: "" },
    forecastTime: { type: Date },
    source: { type: String, enum: ["forecast", "route", "test", "current"], default: "forecast" },
    read: { type: Boolean, default: false },       // user has seen it
    dismissed: { type: Boolean, default: false },  // hidden from Alerts, still in History
    pushSent: { type: Boolean, default: false },   // a browser notification was delivered
  },
  { timestamps: true }
);

module.exports = mongoose.model("Alert", alertSchema);
