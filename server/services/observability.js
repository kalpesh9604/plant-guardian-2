const { randomUUID } = require("node:crypto");

const allowedFields = new Set([
  "requestId",
  "method",
  "route",
  "statusCode",
  "durationMs",
  "errorCode",
  "provider",
  "operation"
]);

function logOperationalEvent(event, fields = {}, logger = console.info) {
  const record = {
    event,
    timestamp: new Date().toISOString()
  };

  for (const [key, value] of Object.entries(fields)) {
    if (allowedFields.has(key) && value !== undefined && value !== null) {
      record[key] = value;
    }
  }

  logger(JSON.stringify(record));
}

function routePattern(req) {
  if (req.route?.path) {
    return `${req.baseUrl || ""}${req.route.path}`;
  }
  return req.path === "/" ? "/" : "unmatched";
}

function requestObservability(req, res, next) {
  const requestId = randomUUID();
  const startedAt = process.hrtime.bigint();
  req.requestId = requestId;
  res.setHeader("X-Request-ID", requestId);

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    logOperationalEvent("http_request", {
      requestId,
      method: req.method,
      route: routePattern(req),
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100
    });
  });

  next();
}

function apiErrorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  let statusCode = Number.isInteger(error.status) ? error.status : 500;
  let code = "INTERNAL_ERROR";
  let message = "An unexpected server error occurred.";

  if (error.code === "entity.too.large" || statusCode === 413) {
    statusCode = 413;
    code = "PAYLOAD_TOO_LARGE";
    message = "Request body is too large.";
  } else if (error.type === "entity.parse.failed" || statusCode === 400) {
    statusCode = 400;
    code = "INVALID_REQUEST_BODY";
    message = "Request body is invalid.";
  } else if (statusCode === 403 && error.code === "CORS_ORIGIN_DENIED") {
    code = "ORIGIN_NOT_ALLOWED";
    message = "Origin is not allowed by CORS.";
  } else {
    statusCode = 500;
  }

  logOperationalEvent("api_error", {
    requestId: req.requestId,
    method: req.method,
    route: routePattern(req),
    statusCode,
    errorCode: code
  }, console.error);

  res.status(statusCode).json({
    code,
    message,
    requestId: req.requestId
  });
}

module.exports = {
  apiErrorHandler,
  logOperationalEvent,
  requestObservability
};
