const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const {
  apiErrorHandler,
  logOperationalEvent,
  requestObservability
} = require("../services/observability");

test("operational logs allowlist fields and API errors do not expose exception details", async t => {
  const captured = [];
  const originalInfo = console.info;
  const originalError = console.error;
  console.info = value => captured.push(value);
  console.error = value => captured.push(value);

  t.after(() => {
    console.info = originalInfo;
    console.error = originalError;
  });

  logOperationalEvent("provider_error", {
    requestId: "request-1",
    provider: "google_gemini",
    operation: "photo_assessment",
    errorCode: "503",
    prompt: "private plant notes",
    token: "secret-token"
  });
  const manualLog = JSON.parse(captured.pop());
  assert.equal(manualLog.provider, "google_gemini");
  assert.equal("prompt" in manualLog, false);
  assert.equal("token" in manualLog, false);

  const app = express();
  app.use(requestObservability);
  app.get("/failure", () => {
    throw new Error("provider secret api-key=do-not-log");
  });
  app.use(apiErrorHandler);
  const server = await new Promise(resolve => {
    const listeningServer = app.listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  t.after(async () => new Promise(resolve => server.close(resolve)));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/failure`);
  assert.equal(response.status, 500);
  const requestId = response.headers.get("x-request-id");
  assert.match(requestId, /^[0-9a-f-]{36}$/i);
  const body = await response.json();
  assert.equal(body.code, "INTERNAL_ERROR");
  assert.equal(body.requestId, requestId);
  assert.doesNotMatch(JSON.stringify(body), /provider secret|do-not-log/);
  assert.doesNotMatch(captured.join("\n"), /provider secret|do-not-log/);
  assert.ok(captured.some(line => JSON.parse(line).requestId === requestId));
});
