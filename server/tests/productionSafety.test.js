const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { apiErrorHandler, requestObservability } = require("../services/observability");

function listen(app) {
  return new Promise(resolve => {
    const server = app.listen(0, "127.0.0.1", () => resolve(server));
  });
}

test("Express trust proxy one-hop configuration works with rate limiting", async t => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(rateLimit({
    windowMs: 60_000,
    limit: 2,
    standardHeaders: "draft-8",
    legacyHeaders: false
  }));
  app.get("/limited", (req, res) => res.json({ ip: req.ip }));
  const server = await listen(app);
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const first = await fetch(`${baseUrl}/limited`, { headers: { "X-Forwarded-For": "203.0.113.10" } });
  const second = await fetch(`${baseUrl}/limited`, { headers: { "X-Forwarded-For": "203.0.113.10" } });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
});

test("valid JSON requests reach routes", async t => {
  const app = express();
  app.use(requestObservability);
  app.use(express.text({ type: ["application/json", "application/*+json"], limit: "1mb" }));
  app.use((req, res, next) => {
    if (typeof req.body === "string" && req.body.length) {
      try { req.body = JSON.parse(req.body); }
      catch (error) { error.status = 400; error.type = "entity.parse.failed"; return next(error); }
    }
    next();
  });
  app.post("/json", (req, res) => res.json(req.body));
  app.use(apiErrorHandler);
  const server = await listen(app);
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const response = await fetch(`${baseUrl}/json`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "valid" })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { name: "valid" });
});

test("malformed JSON requests return a 400 response", async t => {
  const app = express();
  app.use(requestObservability);
  app.use(express.text({ type: ["application/json", "application/*+json"], limit: "1mb" }));
  app.use((req, res, next) => {
    if (typeof req.body === "string" && req.body.length) {
      try { req.body = JSON.parse(req.body); }
      catch (error) { error.status = 400; error.type = "entity.parse.failed"; return next(error); }
    }
    next();
  });
  app.post("/json", (req, res) => res.json(req.body));
  app.use(apiErrorHandler);
  const server = await listen(app);
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const response = await fetch(`${baseUrl}/json`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"name":'
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_REQUEST_BODY");
});
