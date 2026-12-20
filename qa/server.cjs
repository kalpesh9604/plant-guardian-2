// Local-only application harness. This process never opens the application database.
if (!process.env.PLANT_QA_RUN_ID) throw new Error("Run through npm run test:browser.");
process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
process.env.JWT_SECRET = "plant-guardian-qa-isolated-signing-secret";
process.env.GEMINI_API_KEY = "qa-mock-only";
const { createRequire } = require("node:module");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const zlib = require("node:zlib");
const serverRequire = createRequire(path.join(__dirname, "../server/package.json"));
const express = serverRequire("express");
const jwt = serverRequire("jsonwebtoken");
const bcrypt = serverRequire("bcryptjs");
const genai = serverRequire("@google/genai");
genai.GoogleGenAI = class {
  constructor() {
    this.models = { generateContent: async ({ contents }) => {
      if (Array.isArray(contents) && contents.some(item => item?.inlineData)) return { text: JSON.stringify({
        fields: { species: "Epipremnum aureum", commonName: "Golden pothos" }, confidence: null,
        evidence: "Mock visible leaf clues.", alternatives: []
      }) };
      const message = contents?.at(-1)?.parts?.[0]?.text || "";
      if (message.includes("QA_TIMEOUT")) throw Object.assign(new Error("Mock timeout"), { status: 504 });
      if (message.includes("QA_UNAVAILABLE")) throw Object.assign(new Error("Mock unavailable"), { status: 503 });
      if (message.includes("QA_MALFORMED")) return { text: "" };
      if (message.includes("QA_MISSING_CITATION")) return { text: "Unsupported answer." };
      return { text: "Pothos prefers bright indirect light [S1]." };
    } };
  }
};
const db = require("../server/database/db");
require("../server/database/schema");
const { saveEvent } = require("../server/services/plantMemory");
const { setConsent } = require("../server/services/privacyConsent");
const app = express();
const clients = new Map();
app.use((req, res, next) => {
  // Each browser test has a distinct rate-limit bucket in this isolated harness.
  const client = req.get("X-QA-Client");
  if (client && /^qa-[a-f0-9-]+@example[.]test$/.test(client)) {
    if (!clients.has(client)) clients.set(client, clients.size + 1);
    const id = clients.get(client);
    Object.defineProperty(req, "ip", { value: `127.${(id >> 16) & 255}.${(id >> 8) & 255}.${id & 255}`, configurable: true });
  }
  res.setHeader("Access-Control-Allow-Origin", "http://127.0.0.1:5189");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-QA-Client");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: "1mb" }));
app.get("/__qa/health", (_req, res) => res.json({ isolated: true }));

function png(r, g, b) {
  function chunk(type, data) {
    const name = Buffer.from(type);
    const bytes = Buffer.concat([name, data]);
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    const len = Buffer.alloc(4), sum = Buffer.alloc(4);
    len.writeUInt32BE(data.length); sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([len, bytes, sum]);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(8, 0); header.writeUInt32BE(8, 4); header[8] = 8; header[9] = 2;
  const pixels = Buffer.from(Array.from({ length: 8 }, () => [0, ...Array.from({ length: 8 }, () => [r, g, b]).flat()]).flat());
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}
const password = "qa-only-password-123";
const hash = bcrypt.hashSync(password, 10);
app.post("/__qa/seed", (req, res) => {
  const email = `qa-${randomUUID()}@example.test`;
  const owner = Number(db.prepare("INSERT INTO users(name,email,password_hash) VALUES (?,?,?)").run("QA Tester", email, hash).lastInsertRowid);
  const token = jwt.sign({ id: owner, email }, process.env.JWT_SECRET);
  if (req.body?.empty === true) return res.json({ email, password, token, owner });
  const insertPlant = db.prepare("INSERT INTO plants(user_id,name,species,created_at) VALUES (?,?,?,?)");
  const plant = Number(insertPlant.run(owner, "QA Pothos", "Epipremnum aureum", "2025-02-02 12:00:00").lastInsertRowid);
  const second = Number(insertPlant.run(owner, "QA Second", "Monstera deliciosa", "2025-02-01 12:00:00").lastInsertRowid);
  const event = (type, data, date, relatedEventId = null, plantId = plant) => saveEvent(db, {
    plantId, userId: owner, recordType: type, sourceType: "user_reported", summary: type,
    eventData: data, occurredAt: date, relatedEventId
  });
  [20, 20, 20].forEach((value, i) => event("environmental_observation",
    { measurement: { type: "air_temperature", value, unit: "°C", kind: "measured" } },
    `2025-01-0${i + 1} 12:00:00`));
  const assessmentId = event("health_assessment", { recommendations: [{ action: "Check soil" }], userReportedSymptoms: ["yellow leaves"] }, "2025-02-01 12:00:00");
  const treatmentId = event("treatment_performed", {}, "2025-02-02 12:00:00");
  const outcomeId = event("treatment_outcome", { outcome: "improved" }, "2025-02-03 12:00:00", treatmentId);
  const secondOutcomeId = event("treatment_outcome", { outcome: "worsened" }, "2025-02-04 12:00:00", treatmentId);
  event("environmental_observation", { measurement: { type: "air_temperature", value: 35, unit: "°C", kind: "measured" } }, "2025-02-06 12:00:00");
  event("health_assessment", { userReportedSymptoms: ["yellow leaves"] }, "2025-02-05 12:00:00", null, second);
  const photo = db.prepare(`INSERT INTO plant_photos(plant_id,user_id,mime_type,size_bytes,image_data,photo_source,created_at)
    VALUES (?,?,'image/png',?,?,'user_upload',?)`);
  const photos = [[0,180,0], [150,80,30]].map((color, i) => {
    const image = png(...color);
    return Number(photo.run(plant, owner, image.length, image, `2025-03-0${i + 1} 12:00:00`).lastInsertRowid);
  });
  setConsent(db, owner, "gemini_chat", true);
  res.json({ email, password, token, owner, plant, second, photos, assessmentId, treatmentId, outcomeId, secondOutcomeId });
});
for (const [prefix, module] of [
  ["auth", "auth"], ["plants", "plants"], ["care", "care"], ["reminders", "reminders"],
  ["dashboard", "dashboard"], ["memory", "memory"], ["privacy", "privacy"], ["intelligence", "intelligence"],
  ["ai/chat", "chat"], ["ai", "ai"], ["lineage", "lineage"], ["soil", "soil"], ["propagation", "propagation"],
  ["onboarding", "onboarding"]
]) app.use(`/api/${prefix}`, require(`../server/routes/${module}`));
app.use(require("../server/services/observability").apiErrorHandler);
app.listen(5119, "127.0.0.1");
