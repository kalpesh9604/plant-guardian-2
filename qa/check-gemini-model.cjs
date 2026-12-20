// Optional live check. This sends a fixed plant-care prompt to Google.
const { createRequire } = require("node:module");
const path = require("node:path");
const serverRequire = createRequire(path.join(__dirname, "../server/package.json"));

async function main() {
  if (!process.argv.includes("--live")) {
    console.log("Skipped. Pass --live to authorize a Google API request.");
    return;
  }
  if (!process.env.GEMINI_API_KEY?.trim()) {
    console.error("GEMINI_API_KEY is missing.");
    process.exitCode = 1;
    return;
  }
  const { GoogleGenAI } = serverRequire("@google/genai");
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { timeout: 30000 } });
  const model = process.env.GEMINI_CHAT_MODEL || process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-lite";
  try {
    const response = await ai.models.generateContent({ model, contents: "Give one brief tip for caring for a pothos." });
    if (!response.text?.trim()) throw new Error("Empty response");
    console.log("Live Gemini text generation passed.");
  } catch (error) {
    const status = Number(error?.status || error?.error?.code);
    console.error(`Live Gemini check failed${Number.isInteger(status) && status >= 400 && status <= 599 ? ` (HTTP ${status})` : ""}.`);
    process.exitCode = 1;
  }
}

main().catch(() => {
  console.error("Gemini check could not start.");
  process.exitCode = 1;
});
