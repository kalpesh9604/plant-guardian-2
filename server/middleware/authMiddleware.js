const jwt = require("jsonwebtoken");
const db = require("../database/db");

function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication required.",
      requestId: req.requestId
    });
  }

  const token = authHeader.split(" ")[1];

  let decoded;
  try {
    decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );
  } catch {
    return res.status(401).json({
      code: "INVALID_TOKEN",
      message: "Invalid or expired token.",
      requestId: req.requestId
    });
  }

  const userExists = Number.isSafeInteger(decoded.id) &&
    db.prepare("SELECT 1 FROM users WHERE id = ?").get(decoded.id);
  if (!userExists) {
    return res.status(401).json({
      code: "ACCOUNT_UNAVAILABLE",
      message: "This account is no longer available.",
      requestId: req.requestId
    });
  }

  req.user = decoded;
  next();
}

module.exports = authenticateToken;