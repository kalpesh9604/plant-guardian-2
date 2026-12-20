require("dotenv").config({ path: require("node:path").join(__dirname, ".env") });

const express = require("express");
const helmet = require("helmet");
const db = require("./database/db");
const corsMiddleware = require("./middleware/corsMiddleware");
const {
  apiErrorHandler,
  logOperationalEvent,
  requestObservability
} = require("./services/observability");

const app = express();
app.set("trust proxy", 1);
const PORT = process.env.PORT || 5000;

if (!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32) {
  throw new Error("JWT_SECRET must be configured with at least 32 characters.");
}

app.use(requestObservability);
app.use(helmet());
app.use(corsMiddleware);
app.use(express.text({ type: ["application/json", "application/*+json"], limit: "1mb" }));
app.use((req, res, next) => {
  if (typeof req.body !== "string" || req.body.length === 0) {
    return next();
  }
  try {
    req.body = JSON.parse(req.body);
    return next();
  } catch (error) {
    error.status = 400;
    error.type = "entity.parse.failed";
    return next(error);
  }
});

require("./database/schema");

app.use("/api/auth", require("./routes/auth"));
app.use("/api/plants", require("./routes/plants"));
app.use("/api/care", require("./routes/care"));
app.use("/api/reminders", require("./routes/reminders"));
app.use("/api/ai/chat", require("./routes/chat"));
app.use("/api/ai", require("./routes/ai"));
app.use("/api/ai", require("./routes/imageAnalysis"));
app.use("/api/dashboard", require("./routes/dashboard"));
app.use("/api/memory", require("./routes/memory"));
app.use("/api/propagation", require("./routes/propagation"));
app.use("/api/soil", require("./routes/soil"));
app.use("/api/privacy", require("./routes/privacy"));
app.use("/api/lineage", require("./routes/lineage"));
app.use("/api/data-quality", require("./routes/dataQuality"));
app.use("/api/intelligence", require("./routes/intelligence"));
app.use("/api/onboarding", require("./routes/onboarding"));
app.get("/", (req, res) => {
  res.json({
    message: "Plant Guardian API is running!",
    status: "success"
  });
});

app.get("/api/health", (req, res) => {
  db.prepare("SELECT 1").get();
  res.json({ status: "healthy", database: "connected" });
});

app.use((req, res) => {
  res.status(404).json({ message: "API endpoint not found." });
});

app.use(apiErrorHandler);

app.listen(PORT, () => {
  logOperationalEvent("server_started", { operation: "express_api" });
});
