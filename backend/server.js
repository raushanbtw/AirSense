const path = require("path");
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const connectMongo = require("./config/db");

const app = express();
app.use(cors({ origin: "http://localhost:5173" }));
app.use(express.json());
app.use("/api/alerts", require("./routes/alertRoutes"));
app.use("/api/settings", require("./routes/settingsRoutes"));

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/users", require("./routes/userRoutes"));
app.use("/api/location", require("./routes/locationRoutes"));
app.use("/api/air-quality", require("./routes/airQualityRoutes"));
app.use("/api/weather", require("./routes/weatherRoutes"));
app.use("/api/traffic", require("./routes/trafficRoutes"));
app.use("/api/environment", require("./routes/environmentRoutes"));
app.use("/api/geocode", require("./routes/geocodeRoutes"));
app.use("/api/ml", require("./routes/mlRoutes"));
app.use("/api/history", require("./routes/historyRoutes"));

connectMongo();

const PORT = process.env.PORT || 5000;
const swaggerUi = require("swagger-ui-express");
app.use("/docs", swaggerUi.serve, (req, res, next) =>
  swaggerUi.setup(require("./swagger-output.json"))(req, res, next)
);
// app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

const cron = require("node-cron");
const { execFile } = require("child_process");
cron.schedule("0 * * * *", () =>
  execFile("node", [path.join(__dirname, "scripts/collect.js")], (e, out, err) => console.log(out || err))
);
app.use(cors({ origin: true }));
app.listen(PORT, "0.0.0.0", () => console.log(`Server running on port ${PORT}`));