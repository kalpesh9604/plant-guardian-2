const express = require("express");
const { createHash, randomUUID } = require("node:crypto");
const { GoogleGenAI } = require("@google/genai");
const { rateLimit } = require("express-rate-limit");
const db = require("../database/db");
const authenticateToken = require("../middleware/authMiddleware");
const { getConsent } = require("../services/privacyConsent");
const { researchProfiles } = require("../services/botanicalLibrary");
const { logOperationalEvent } = require("../services/observability");
const {
  buildSystemInstruction,
  toGeminiContents,
  getProviderErrorResponse
} = require("../services/plantChat");

const router = express.Router();
router.use(authenticateToken);

const chatMessageLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: req => String(req.user.id),
  message: { message: "Too many chat messages. Please wait a moment and try again." }
});

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function getOwnedSession(sessionId, userId) {
  return db.prepare(`
    SELECT s.id, s.user_id, s.plant_id, s.title, s.created_at,
           s.updated_at, p.name AS plant_name
    FROM ai_chat_sessions AS s
    LEFT JOIN plants AS p
      ON p.id = s.plant_id AND p.user_id = s.user_id
    WHERE s.id = ? AND s.user_id = ?
  `).get(sessionId, userId);
}

function getSessionMessages(sessionId, userId) {
  return db.prepare(`
    SELECT m.id, m.role, m.content, m.created_at,
           l.run_id AS lineage_run_id, l.provider AS lineage_provider,
           l.model AS lineage_model, l.prompt_version AS lineage_prompt_version,
           l.input_references AS lineage_input_references,
           l.input_snapshot AS lineage_input_snapshot,
           l.output_references AS lineage_output_references,
           l.limitations AS lineage_limitations,
           l.replayability AS lineage_replayability
    FROM ai_chat_messages AS m
    LEFT JOIN ai_chat_lineage AS l
      ON l.assistant_message_id = m.id AND l.user_id = m.user_id
    WHERE m.id IN (
      SELECT id
      FROM ai_chat_messages
      WHERE session_id = ? AND user_id = ?
      ORDER BY id DESC
      LIMIT 100
    )
    ORDER BY m.id ASC
  `).all(sessionId, userId).map(message => {
    if (!message.lineage_run_id) return message;
    return {
      ...message,
      lineage: {
        runId: message.lineage_run_id,
        provider: message.lineage_provider,
        model: message.lineage_model,
        promptVersion: message.lineage_prompt_version,
        inputReferences: JSON.parse(message.lineage_input_references),
        inputSnapshot: JSON.parse(message.lineage_input_snapshot),
        outputReferences: JSON.parse(message.lineage_output_references),
        limitations: JSON.parse(message.lineage_limitations),
        replayability: message.lineage_replayability
      }
    };
  });
}

router.get("/sessions", (req, res) => {
  const sessions = db.prepare(`
    SELECT s.id, s.plant_id, s.title, s.created_at, s.updated_at,
           p.name AS plant_name
    FROM ai_chat_sessions AS s
    LEFT JOIN plants AS p
      ON p.id = s.plant_id AND p.user_id = s.user_id
    WHERE s.user_id = ?
    ORDER BY s.updated_at DESC, s.id DESC
    LIMIT 100
  `).all(req.user.id);

  res.json({ sessions });
});

router.post("/sessions", (req, res) => {
  const plantId = req.body?.plant_id ?? null;
  if (plantId !== null && (!Number.isInteger(plantId) || plantId < 1)) {
    return res.status(400).json({ message: "Invalid plant ID." });
  }

  if (plantId !== null) {
    const plant = db.prepare(`
      SELECT id FROM plants WHERE id = ? AND user_id = ?
    `).get(plantId, req.user.id);
    if (!plant) {
      return res.status(404).json({ message: "Plant not found." });
    }
  }

  const result = db.prepare(`
    INSERT INTO ai_chat_sessions (user_id, plant_id)
    VALUES (?, ?)
  `).run(req.user.id, plantId);

  const session = db.prepare(`
    SELECT s.id, s.plant_id, s.title, s.created_at, s.updated_at,
           p.name AS plant_name
    FROM ai_chat_sessions AS s
    LEFT JOIN plants AS p
      ON p.id = s.plant_id AND p.user_id = s.user_id
    WHERE s.id = ? AND s.user_id = ?
  `).get(result.lastInsertRowid, req.user.id);

  return res.status(201).json({ session });
});

router.get("/sessions/:sessionId/messages", (req, res) => {
  const sessionId = parseId(req.params.sessionId);
  if (!sessionId) {
    return res.status(400).json({ message: "Invalid chat session ID." });
  }

  if (!getOwnedSession(sessionId, req.user.id)) {
    return res.status(404).json({ message: "Chat session not found." });
  }

  res.json({ messages: getSessionMessages(sessionId, req.user.id) });
});

router.post("/sessions/:sessionId/messages", chatMessageLimiter, async (req, res) => {
  const sessionId = parseId(req.params.sessionId);
  if (!sessionId) {
    return res.status(400).json({ message: "Invalid chat session ID." });
  }

  const message = req.body?.message;
  if (
    typeof message !== "string" ||
    !message.trim() ||
    message.trim().length > 2000
  ) {
    return res.status(400).json({
      message: "Message must contain 1 to 2000 characters."
    });
  }

  const session = getOwnedSession(sessionId, req.user.id);
  if (!session) {
    return res.status(404).json({ message: "Chat session not found." });
  }

  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      message: "The AI assistant is not configured. Add GEMINI_API_KEY to the server environment."
    });
  }
  if (!getConsent(db, req.user.id, "gemini_chat")) {
    return res.status(428).json({
      code: "AI_CONSENT_REQUIRED",
      message: "Review and enable Google Gemini chat in Settings before sending messages or plant context.",
      requestId: req.requestId
    });
  }

  const plant = session.plant_id
    ? db.prepare(`
        SELECT id, name, species, location, sunlight_preference,
               watering_interval_days, last_watered_at
        FROM plants
        WHERE id = ? AND user_id = ?
      `).get(session.plant_id, req.user.id)
    : null;

  const careRecords = plant
    ? db.prepare(`
        SELECT id, action_type, observation, notes, created_at
        FROM care_logs
        WHERE plant_id = ? AND user_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 5
      `).all(plant.id, req.user.id)
    : [];
  const history = db.prepare(`
    SELECT id, role, content
    FROM ai_chat_messages
    WHERE session_id = ? AND user_id = ?
    ORDER BY id DESC
    LIMIT 20
  `).all(sessionId, req.user.id).reverse();

  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { timeout: 30000 }
  });
  const model = process.env.GEMINI_CHAT_MODEL ||
    process.env.GEMINI_IMAGE_MODEL ||
    "gemini-3.1-flash-lite";
  const researchSources = req.body?.research === true ? researchProfiles(message).slice(0, 3) : [];
  const systemInstruction = buildSystemInstruction(plant, careRecords) + (req.body?.research === true ? `
For this botanical research question, use only the supplied reference summaries for factual botanical claims.
Cite supporting summaries using their IDs in square brackets. Compare alternatives and identify disagreements or gaps.
Do not invent citations or URLs. Distinguish documented guidance from hypotheses. If sources do not answer the question, say so.
Reference summaries: ${JSON.stringify(researchSources.map((p, i) => ({ id: `S${i + 1}`, ...p })))}` : "");
  const promptHash = createHash("sha256")
    .update(systemInstruction)
    .digest("hex");
  const inputMessageHash = createHash("sha256")
    .update(message.trim())
    .digest("hex");

  let reply;
  try {
    const response = await ai.models.generateContent({
      model,
      contents: toGeminiContents([
        ...history,
        { role: "user", content: message.trim() }
      ]),
      config: {
        systemInstruction,
        maxOutputTokens: 700,
        temperature: 0.4
      }
    });
    reply = response.text?.trim();
  } catch (error) {
    const providerError = getProviderErrorResponse(error);
    logOperationalEvent("provider_error", {
      requestId: req.requestId,
      method: req.method,
      route: "/api/ai/chat/sessions/:sessionId/messages",
      provider: "google_gemini",
      operation: "chat_completion",
      errorCode: String(providerError.status)
    }, console.error);
    return res.status(providerError.status).json({
      message: providerError.message
    });
  }

  if (typeof reply !== "string" || !reply || reply.length > 10000 || /[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(reply)) {
    return res.status(502).json({
      message: "Gemini returned an invalid response. Please try again."
    });
  }
  if (req.body?.research === true) {
    const citations = [...reply.matchAll(/\[S(\d+)\]/g)].map(match => Number(match[1]));
    if (citations.some(id => id < 1 || id > researchSources.length) ||
        (researchSources.length > 0 && citations.length === 0)) {
      return res.status(502).json({ message: "Gemini returned an unverified reference. Please try again." });
    }
  }

  const lineageRunId = randomUUID();
  const saveMessages = db.transaction(() => {
    const userMessage = db.prepare(`
      INSERT INTO ai_chat_messages (session_id, user_id, role, content)
      VALUES (?, ?, 'user', ?)
    `).run(sessionId, req.user.id, message.trim());
    const assistantMessage = db.prepare(`
      INSERT INTO ai_chat_messages (session_id, user_id, role, content)
      VALUES (?, ?, 'assistant', ?)
    `).run(sessionId, req.user.id, reply);

    db.prepare(`
      INSERT INTO ai_chat_lineage (
        run_id, user_id, session_id, user_message_id, assistant_message_id,
        provider, model, prompt_version, input_references, input_snapshot,
        output_references, limitations, replayability
      ) VALUES (?, ?, ?, ?, ?, 'google_gemini', ?, 'plant-chat-prompt-v1',
                ?, ?, ?, ?, 'traceable_only')
    `).run(
      lineageRunId,
      req.user.id,
      sessionId,
      userMessage.lastInsertRowid,
      assistantMessage.lastInsertRowid,
      model,
      JSON.stringify({
        sessionId,
        priorMessageIds: history.map(item => item.id),
        currentUserMessageId: userMessage.lastInsertRowid,
        careRecordIds: careRecords.map(item => item.id),
        plantId: plant?.id || null,
        researchSourceUrls: researchSources.map(p => p.url)
      }),
      JSON.stringify({
        promptSha256: promptHash,
        inputMessageSha256: inputMessageHash,
        conversationMessageCount: history.length + 1,
        plantContextIncluded: Boolean(plant),
        careRecordCount: careRecords.length,
        generationConfig: {
          maxOutputTokens: 700,
          temperature: 0.4
        }
      }),
      JSON.stringify({
        userMessageId: userMessage.lastInsertRowid,
        assistantMessageId: assistantMessage.lastInsertRowid
      }),
      JSON.stringify([
        "Gemini output is generated text, not verified botanical evidence.",
        "Provider model behavior may change; exact replay is not guaranteed.",
        "Conversation sequence does not establish that an intervention caused a plant outcome."
      ])
    );

    const title = message.trim().replace(/\s+/g, " ").slice(0, 60);
    db.prepare(`
      UPDATE ai_chat_sessions
      SET title = CASE WHEN title = 'New chat' THEN ? ELSE title END,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND user_id = ?
    `).run(title, sessionId, req.user.id);
  });
  saveMessages();

  const messages = getSessionMessages(sessionId, req.user.id);
  const updatedSession = getOwnedSession(sessionId, req.user.id);
  return res.json({ session: updatedSession, messages, lineageRunId, researchSources });
});

router.delete("/sessions/:sessionId", (req, res) => {
  const sessionId = parseId(req.params.sessionId);
  if (!sessionId) {
    return res.status(400).json({ message: "Invalid chat session ID." });
  }

  const result = db.prepare(`
    DELETE FROM ai_chat_sessions
    WHERE id = ? AND user_id = ?
  `).run(sessionId, req.user.id);

  if (result.changes === 0) {
    return res.status(404).json({ message: "Chat session not found." });
  }

  return res.json({ message: "Chat session deleted." });
});

module.exports = router;
