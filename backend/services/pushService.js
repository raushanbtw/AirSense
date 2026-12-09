const webpush = require("web-push");
const PushSubscription = require("../models/PushSubscription");

const configured = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

if (configured) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:admin@example.com",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
} else {
  console.warn("VAPID keys missing in .env: push notifications are disabled");
}

// Sends a notification to every browser this user has registered.
async function sendPushToUser(userId, payload) {
  if (!configured) return { sent: 0, failed: 0, skipped: "VAPID keys missing" };

  const subs = await PushSubscription.find({ user: userId });
  if (subs.length === 0) return { sent: 0, failed: 0, skipped: "No browser registered for push" };

  let sent = 0;
  let failed = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload));
        sent++;
      } catch (err) {
        failed++;
        // 404/410 means the browser unsubscribed: remove the dead registration
        if (err.statusCode === 404 || err.statusCode === 410) {
          await PushSubscription.deleteOne({ _id: s._id });
        } else {
          console.error("Push error:", err.statusCode, err.message);
        }
      }
    })
  );
  return { sent, failed };
}

module.exports = { sendPushToUser };
