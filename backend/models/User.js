const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, select: false },
    age: { type: Number, min: 1, max: 120 },

    healthProfile: {
      asthma: { type: Boolean, default: false },
      elderly: { type: Boolean, default: false },
      children: { type: Boolean, default: false },
    },

    alertPreferences: {
      enabled: { type: Boolean, default: true },
      pushEnabled: { type: Boolean, default: true },
      aqiThreshold: { type: Number, default: 150, min: 0, max: 500 },
    },

    // Where alerts are checked. Set from the Profile page.
    location: {
      latitude: { type: Number, min: -90, max: 90 },
      longitude: { type: Number, min: -180, max: 180 },
      label: { type: String, trim: true },
    },

    // Bookkeeping so the same episode does not alert every check
    alertState: {
      armed: { type: Boolean, default: true },
      lastSentAt: Date,
      lastCategory: String,
      lastAqi: Number,
    },

    // Browser push (Firebase Cloud Messaging) registration tokens
    pushTokens: [
      {
        token: { type: String, required: true },
        addedAt: { type: Date, default: Date.now },
      },
    ],
  },
  {
    timestamps: true,
    toJSON: {
      // Never send the password hash, push tokens or alert bookkeeping to the browser
      transform: (doc, ret) => {
        delete ret.password;
        delete ret.pushTokens;
        delete ret.alertState;
        delete ret.__v;
        return ret;
      },
    },
  }
);

module.exports = mongoose.model("User", userSchema);