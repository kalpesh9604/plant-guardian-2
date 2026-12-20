const express = require("express");
const db = require("../database/db");
const authenticateToken = require("../middleware/authMiddleware");
const { getDataQualityReport } = require("../services/dataQuality");

const router = express.Router();
router.use(authenticateToken);

router.get("/", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Cache-Control", "no-store");
  res.json(getDataQualityReport(db, req.user.id));
});

module.exports = router;
