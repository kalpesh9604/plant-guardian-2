const test = require("node:test");
const assert = require("node:assert/strict");

process.env.CORS_ORIGIN =
  "http://localhost:5173,http://127.0.0.1:5173,https://plant-guardian-2.vercel.app";
const express = require("express");
const corsMiddleware = require("../middleware/corsMiddleware");

function createApp() {
  const app = express();
  app.use(corsMiddleware);
  app.get("/api/health", (req, res) => res.json({ status: "healthy" }));
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ code: error.code });
  });
  return app;
}

test("CORS allows configured development origins and credentials", async t => {
  const server = await new Promise(resolve => {
    const listeningServer = createApp().listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  for (const origin of ["http://localhost:5173", "http://127.0.0.1:5173"]) {
    const response = await fetch(`${baseUrl}/api/health`, { headers: { Origin: origin } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(response.headers.get("access-control-allow-credentials"), "true");
  }
});

test("CORS rejects unauthorized origins", async t => {
  const server = await new Promise(resolve => {
    const listeningServer = createApp().listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const response = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: "https://unauthorized.example" }
  });
  assert.equal(response.status, 403);
  assert.equal(await response.json().then(body => body.code), "ORIGIN_NOT_ALLOWED");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("CORS allows the configured production frontend origin", async t => {
  const server = await new Promise(resolve => {
    const listeningServer = createApp().listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const origin = "https://plant-guardian-2.vercel.app";

  const response = await fetch(`${baseUrl}/api/health`, { headers: { Origin: origin } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
});

test("CORS handles OPTIONS preflight for allowed origins", async t => {
  const server = await new Promise(resolve => {
    const listeningServer = createApp().listen(0, "127.0.0.1", () => resolve(listeningServer));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const response = await fetch(`${baseUrl}/api/health`, {
    method: "OPTIONS",
    headers: {
      Origin: "http://localhost:5173",
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "authorization"
    }
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "http://localhost:5173");
  assert.equal(response.headers.get("access-control-allow-methods").includes("GET"), true);
});
