const developmentOrigins = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174"
];

function parseOrigins(value) {
  return (value || "")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean);
}

function getAllowedOrigins(environment = process.env) {
  const configured = parseOrigins(environment.CORS_ORIGIN);
  if (configured.length > 0) {
    return configured;
  }
  return environment.NODE_ENV === "production" ? [] : developmentOrigins;
}

const allowedOrigins = getAllowedOrigins();

module.exports = function corsMiddleware(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next();

  if (!allowedOrigins.includes(origin)) {
    res.setHeader("Vary", "Origin");
    return res.status(403).json({
      code: "ORIGIN_NOT_ALLOWED",
      message: "Origin is not allowed by CORS.",
      requestId: req.requestId
    });
  }

  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Vary", "Origin");

  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    res.setHeader("Content-Length", "0");
    return res.status(204).end();
  }

  next();
};

module.exports.getAllowedOrigins = getAllowedOrigins;
