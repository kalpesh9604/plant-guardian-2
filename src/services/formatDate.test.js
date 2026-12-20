import test from "node:test";
import assert from "node:assert/strict";
import { formatDate, formatDateTime } from "./formatDate.js";

test("missing dates are shown as unavailable", () => {
  for (const value of [null, undefined, "", "  ", "invalid"]) {
    assert.equal(formatDate(value), "Date unavailable");
    assert.equal(formatDateTime(value), "Date unavailable");
  }
});

test("SQLite timestamps are interpreted as UTC", () => {
  assert.equal(formatDateTime("2026-12-20 12:34:56", "utc"), "2026-12-20 12:34 UTC");
  assert.equal(formatDate("2026-12-20 12:34:56", "utc"), "2026-12-20 UTC");
});
