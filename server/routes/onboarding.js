const express = require("express");
const multer = require("multer");
const jwt = require("jsonwebtoken");
const { randomUUID, createHash } = require("node:crypto");
const { GoogleGenAI } = require("@google/genai");
const db = require("../database/db");
const authenticate = require("../middleware/authMiddleware");
const { getConsent } = require("../services/privacyConsent");
const { fields, parseIdentification, makeDraft } = require("../services/botanicalOnboarding");
const { validatePlant, createPlant } = require("../services/plantCreation");
const { savePhoto, saveEvent } = require("../services/plantMemory");
const { hasValidImageSignature } = require("../services/imageValidation");
const { rateLimit } = require("express-rate-limit");
const router = express.Router();
router.use(authenticate);
router.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
const upload = multer({ storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 3, fields: 4, fieldSize: 32768, parts: 7 } }).array("photos", 3);
router.use((req, res, next) => upload(req, res, error => {
  if (error) return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ message: "Use up to three images of 5 MB each." });
  if ((req.files || []).some(file => !hasValidImageSignature(file)))
    return res.status(400).json({ message: "Use valid JPG, PNG or WEBP images." });
  next();
}));
const hashes = files => files.map(f => createHash("sha256").update(f.buffer).digest("hex"));
const sign = (userId, draft, photoHashes) => jwt.sign({ userId, draft, photoHashes, id: randomUUID() },
  process.env.JWT_SECRET, { audience: "plant-onboarding", expiresIn: "15m" });
const identifyLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: "draft-8",
  legacyHeaders: false, keyGenerator: req => String(req.user.id),
  message: { message: "Identification limit reached. Try again later or look up a name locally." } });
router.post("/suggest", (req, res, next) => {
  if (req.files?.length && req.body?.mode !== "local") return identifyLimit(req, res, next);
  next();
}, async (req, res) => {
  const name = req.body?.name || "";
  const files = req.files || [];
  if (typeof name !== "string" || name.length > 120 || (!name.trim() && !files.length))
    return res.status(400).json({ message: "Enter a plant name or select photos." });
  let identification = null;
  if (req.body?.mode === "local" && !name.trim())
    return res.status(400).json({ message: "Enter a name for local lookup." });
  if (files.length && req.body?.mode !== "local") {
    if (req.body?.consent !== "true" && req.body?.consent !== true)
      return res.status(428).json({ message: "Confirm permission to send these photos to Gemini." });
    if (!getConsent(db, req.user.id, "gemini_image"))
      return res.status(428).json({ message: "Enable Gemini photo assessment in Settings before sending photos." });
    if (!process.env.GEMINI_API_KEY) return res.status(503).json({ message: "Photo identification is unavailable. Look up a name or enter a profile manually." });
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { timeout: 30000 } });
      const prompt = `Suggest a cautious botanical profile from these plant photos and any label. User name hint: ${JSON.stringify(name)}.
Return JSON with fields, confidence (0 to 1 or null), evidence (visible clues and uncertainty), and alternatives (up to 3 objects with species and reason).
fields must contain only these keys: ${fields.join(", ")}. Values are short strings or null when unknown.
Do not invent measurements, sources, safety assurances or certainty. Leave unsupported toxicity unknown.`;
      const response = await ai.models.generateContent({
        model: process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-lite",
        contents: [...files.map(f => ({ inlineData: { mimeType: f.mimetype, data: f.buffer.toString("base64") } })), prompt],
        config: { responseMimeType: "application/json", maxOutputTokens: 1400, temperature: 0.2 }
      });
      identification = parseIdentification(response.text);
    } catch (error) {
      const status = Number(error?.status || error?.code);
      if (status === 504) return res.status(504).json({ message: "Identification timed out. Try again or use a name." });
      return res.status(502).json({ message: "Identification could not be verified. Try again or use a name." });
    }
  }
  const draft = makeDraft(name, identification);
  res.json({ draft, draftToken: sign(req.user.id, draft, hashes(files)) });
});
router.post("/confirm", (req, res) => {
  let body;
  try { body = typeof req.body?.payload === "string" ? JSON.parse(req.body.payload) : req.body; }
  catch { return res.status(400).json({ message: "Invalid profile." }); }
  if (!body || body.confirmed !== true || typeof body.draftToken !== "string")
    return res.status(400).json({ message: "Confirm the profile before saving." });
  let signed;
  try { signed = jwt.verify(body.draftToken, process.env.JWT_SECRET, { audience: "plant-onboarding" }); }
  catch { return res.status(400).json({ message: "The draft expired. Create a new draft." }); }
  if (signed.userId !== req.user.id) return res.status(404).json({ message: "Draft not found." });
  const values = body.values;
  if (!values || !fields.every(key => typeof values[key] === "string" && values[key].length <= 300) ||
      JSON.stringify(signed.photoHashes) !== JSON.stringify(hashes(req.files || [])))
    return res.status(400).json({ message: "Invalid profile or changed photos. Create a new draft." });
  const input = { name: body.name, species: values.species.trim() || null, location: body.location || null,
    sunlight_preference: values.light.trim().slice(0, 120) || null, watering_interval_days: body.wateringDays };
  const error = validatePlant(input);
  if (error) return res.status(400).json({ message: error });
  const save = db.transaction(() => {
    const existing = db.prepare(`SELECT plant_id FROM plant_memory_events WHERE user_id = ?
      AND json_extract(event_data, '$.onboardingProfile.draftId') = ?`).get(req.user.id, signed.id);
    if (existing) return db.prepare("SELECT * FROM plants WHERE id = ? AND user_id = ?").get(existing.plant_id, req.user.id);
    const plant = createPlant(db, req.user.id, input);
    const clean = Object.fromEntries(fields.map(key => [key, values[key].trim()]));
    const sameSpecies = clean.species === signed.draft.values.species;
    const provenance = Object.fromEntries(fields.map(key => [key, !clean[key] ? "unknown" :
      sameSpecies && clean[key] === signed.draft.values[key] ? signed.draft.provenance[key] : "user_confirmed"]));
    const profile = { draftId: signed.id, values: clean, provenance, confidence: sameSpecies ? signed.draft.confidence : null,
      evidence: sameSpecies ? signed.draft.evidence : "", alternatives: sameSpecies ? signed.draft.alternatives : [],
      source: sameSpecies ? signed.draft.source : null,
      fieldSources: sameSpecies && clean.toxicity === signed.draft.values.toxicity ? signed.draft.fieldSources || {} : {} };
    saveEvent(db, { plantId: plant.id, userId: req.user.id, recordType: "observation", sourceType: "user_reported",
      summary: "Botanical profile confirmed", eventData: { onboardingProfile: profile } });
    for (const file of req.files || []) {
      const photoId = savePhoto(db, { plantId: plant.id, userId: req.user.id, mimeType: file.mimetype,
        imageData: file.buffer, photoSource: "user_upload" });
      saveEvent(db, { plantId: plant.id, userId: req.user.id, recordType: "observation", sourceType: "user_reported",
        summary: "Onboarding photo", eventData: {}, photoId });
    }
    return plant;
  });
  return res.status(201).json({ plant: save() });
});
router.get("/plants/:id/profile", (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || !db.prepare("SELECT 1 FROM plants WHERE id = ? AND user_id = ?").get(id, req.user.id))
    return res.status(404).json({ message: "Plant not found." });
  const row = db.prepare(`SELECT json_extract(event_data, '$.onboardingProfile') AS profile FROM plant_memory_events
    WHERE plant_id = ? AND user_id = ? AND json_type(event_data, '$.onboardingProfile') = 'object' ORDER BY id DESC LIMIT 1`)
    .get(id, req.user.id);
  return res.json({ profile: row ? JSON.parse(row.profile) : null });
});
module.exports = router;
