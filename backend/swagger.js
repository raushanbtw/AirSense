const swaggerAutogen = require("swagger-autogen")({ openapi: "3.0.0" });

const doc = {
  info: { title: "AirSense API", version: "1.0.0" },
  servers: [{ url: "http://localhost:5000" }],
};

swaggerAutogen("./swagger-output.json", ["./server.js"], doc);