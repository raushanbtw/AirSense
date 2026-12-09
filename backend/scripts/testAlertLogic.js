const { evaluateAlert } = require("../utils/alertLogic");

const asthmaUser = {
  alertPreferences: { enabled: true, aqiThreshold: 150 },
  healthProfile: { asthma: true, elderly: false, children: false },
};
const mutedUser = { alertPreferences: { enabled: false, aqiThreshold: 100 } };

console.log("1) AQI 120, threshold 150 (expect no alert):");
console.log(evaluateAlert(asthmaUser, 120));

console.log("\n2) AQI 240, asthma user (expect alert):");
console.log(evaluateAlert(asthmaUser, 240, { place: "Dhanbad", time: "6 PM" }));

console.log("\n3) Alerts turned off (expect no alert):");
console.log(evaluateAlert(mutedUser, 400));

console.log("\n4) Bad value (expect no alert):");
console.log(evaluateAlert(asthmaUser, "abc"));
