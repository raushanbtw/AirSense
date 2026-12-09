const Alert = require("../models/Alert");
const { evaluateAlert, getCategory, buildAdvice } = require("../utils/alertLogic");
const { sendPushToUser } = require("./pushService");

const DUPLICATE_WINDOW_HOURS = 6;

async function deliver(user, alert) {
  if (user.alertPreferences?.pushEnabled === false) {
    return { sent: 0, failed: 0, skipped: "Push is turned off in settings" };
  }
  const result = await sendPushToUser(user._id, {
    title: alert.title,
    body: alert.message,
    alertId: String(alert._id),
    url: "/",
  });
  if (result.sent > 0) {
    alert.pushSent = true;
    await alert.save();
  }
  return result;
}

async function createAlertIfNeeded(user, aqi, context = {}) {
  const result = evaluateAlert(user, aqi, context);
  if (!result.shouldAlert) return { created: false, reason: result.reason };

  const since = new Date(Date.now() - DUPLICATE_WINDOW_HOURS * 60 * 60 * 1000);
  const existing = await Alert.findOne({
    user: user._id,
    place: context.place || "",
    category: result.category,
    createdAt: { $gte: since },
  });
  if (existing) {
    return { created: false, reason: "Same alert was already created recently", alert: existing };
  }

  const alert = await Alert.create({
    user: user._id,
    title: result.title,
    message: result.message,
    aqi: result.aqi,
    category: result.category,
    advice: result.advice,
    place: context.place || "",
    forecastTime: context.forecastTime,
    source: context.source || "forecast",
  });
  const push = await deliver(user, alert);
  return { created: true, alert, push };
}

// For the "Send test alert" button: ignores threshold and duplicate rules.
async function createTestAlert(user, context = {}) {
  const aqi = 250;
  const category = getCategory(aqi);
  const advice = buildAdvice(aqi, user.healthProfile);
  const alert = await Alert.create({
    user: user._id,
    title: `Test alert: ${category} (${aqi})`,
    message: `This is a test alert to check your notifications. ${advice.join(" ")}`,
    aqi,
    category,
    advice,
    place: context.place || "Test location",
    source: "test",
  });
  const push = await deliver(user, alert);
  return { alert, push };
}

module.exports = { createAlertIfNeeded, createTestAlert };
