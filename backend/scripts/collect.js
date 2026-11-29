const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const { getEnvironment } = require("../services/environmentService");
const { storeEnvironment } = require("../services/storageService");
const { writeApi } = require("../config/influx");

// Places to collect for. Edit this list.
// Each request returns the nearest stations, so a few spread-out points in
// one city cover its stations. The last two are approximate points I chose,
// not verified station positions.
const LOCATIONS = [
  { name: "Patna centre (IGSC)", lat: 25.5941, lon: 85.1376 },
  { name: "Patna west (Danapur area)", lat: 25.62, lon: 85.05 },
  { name: "Patna east", lat: 25.6, lon: 85.17 },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  console.log(`[${new Date().toISOString()}] collecting for ${LOCATIONS.length} locations`);

  for (const place of LOCATIONS) {
    try {
      const env = await getEnvironment(place.lat, place.lon);

      if (env.unavailable.length === 4) {
        console.log(`${place.name}: all sources failed`);
        continue;
      }

      const points = await storeEnvironment(env);
      const missing = env.unavailable.join(",") || "none";
      console.log(`${place.name}: stored ${points} points, unavailable: ${missing}`);
    } catch (error) {
      console.error(`${place.name}: failed: ${error.message}`);
    }

    await sleep(1500); // be gentle with the free APIs
  }

  await writeApi.close();
  console.log("collection finished");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});gg