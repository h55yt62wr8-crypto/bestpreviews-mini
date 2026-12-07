import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { verifyInitData } from "../src/auth.js";
import { normalizeTarget } from "../src/connectors.js";

const TOKEN = "123456:TEST_TOKEN";

function sign(fields, token = TOKEN) {
  const p = new URLSearchParams(fields);
  const check = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("\n");
  const key = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  p.set("hash", crypto.createHmac("sha256", key).update(check).digest("hex"));
  return p.toString();
}

test("verifyInitData accepts valid, fresh data", () => {
  const raw = sign({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 42, username: "alice" }) });
  assert.equal(verifyInitData(raw, TOKEN, 3600).id, 42);
});

test("verifyInitData rejects tampering, wrong token and stale data", () => {
  const now = String(Math.floor(Date.now() / 1000));
  const raw = sign({ auth_date: now, user: JSON.stringify({ id: 42 }) });
  assert.equal(verifyInitData(raw.replace("42", "43"), TOKEN, 3600), null);
  assert.equal(verifyInitData(raw, "999:OTHER", 3600), null);
  const old = sign({ auth_date: String(Number(now) - 7200), user: JSON.stringify({ id: 42 }) });
  assert.equal(verifyInitData(old, TOKEN, 3600), null);
  assert.equal(verifyInitData("", TOKEN, 3600), null);
  assert.equal(verifyInitData("hash=zz", TOKEN, 3600), null);
});

test("normalizeTarget validates per vector", () => {
  assert.equal(normalizeTarget("email", " Bob@Example.COM "), "bob@example.com");
  assert.equal(normalizeTarget("email", "nope"), null);
  assert.equal(normalizeTarget("domain", "https://Sub.Example.com/path?q"), "sub.example.com");
  assert.equal(normalizeTarget("domain", "localhost"), null);
  assert.equal(normalizeTarget("ip", "8.8.8.8"), "8.8.8.8");
  assert.equal(normalizeTarget("ip", "999.1.1.1"), null);
  assert.equal(normalizeTarget("username", "@some_user"), "some_user");
  assert.equal(normalizeTarget("username", "a b"), null);
  assert.equal(normalizeTarget("wallet", "x"), null);
});
