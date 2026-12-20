// This optional check sends one fixed, non-user prompt to Google only after opt-in.
if (process.env.PLANT_QA_REAL_GEMINI_CONSENT !== "YES" || !process.env.GEMINI_API_KEY?.trim()) {
  console.log("Skipped. Existing GEMINI_API_KEY and explicit PLANT_QA_REAL_GEMINI_CONSENT=YES are required.");
  process.exit(0);
}
const { createRequire } = require("node:module");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const serverRequire = createRequire(path.join(__dirname, "../server/package.json"));
async function main() {
  process.env.PLANT_GUARDIAN_DB_PATH = ":memory:";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  const express = serverRequire("express");
  const jwt = serverRequire("jsonwebtoken");
  const db = require("../server/database/db");
  require("../server/database/schema");
  const { setConsent } = require("../server/services/privacyConsent");
  const owner = Number(db.prepare("INSERT INTO users(name,email,password_hash) VALUES ('QA','qa@example.test','unused')").run().lastInsertRowid);
  setConsent(db, owner, "gemini_chat", true);
  const app = express();
  app.use(express.json());
  app.use("/chat", require("../server/routes/chat"));
  const server = await new Promise(resolve => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}/chat`;
    const headers = { Authorization: `Bearer ${jwt.sign({ id: owner }, process.env.JWT_SECRET)}`, "Content-Type": "application/json" };
    const session = await fetch(base + "/sessions", { method: "POST", headers, body: JSON.stringify({ plant_id: null }) });
    if (!session.ok) throw new Error("Session failed");
    const id = (await session.json()).session.id;
    const response = await fetch(`${base}/sessions/${id}/messages`, { method: "POST", headers,
      body: JSON.stringify({ message: "What light does pothos prefer?", research: true }) });
    if (!response.ok) throw new Error("Provider check failed");
    const result = await response.json();
    if (!result.messages?.some(m => m.role === "assistant" && /\[S1\]/.test(m.content)) ||
        !result.researchSources?.length) throw new Error("Invalid response");
    console.log("Live Gemini research integration check passed.");
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
}
main().catch(() => { console.error("Live Gemini connectivity check failed. Provider details withheld."); process.exitCode = 1; });
