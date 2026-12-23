import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addNonce,
  clientAddress,
  contentSecurityPolicy,
  isLoopbackHost,
  normalizeAddress,
  proxyMode,
  RateLimiter,
  requestIsSecure,
} from "../src/http-security.js";

test("the token bucket rejects bursts over capacity and refills over time", () => {
  let now = 1000;
  const limiter = new RateLimiter({
    capacity: 2,
    refillPerSecond: 1,
    clock: () => now,
  });
  assert.equal(limiter.take("ip").ok, true);
  assert.equal(limiter.take("ip").ok, true);
  const blocked = limiter.take("ip");
  assert.equal(blocked.ok, false);
  assert.equal(blocked.retryAfterSec, 1);

  now += 1100;
  assert.equal(limiter.take("ip").ok, true);
  // Buckets are per key; one noisy address cannot spend another's budget.
  assert.equal(limiter.take("other-ip").ok, true);
});

test("prune removes only buckets that have been idle", () => {
  let now = 0;
  const limiter = new RateLimiter({
    capacity: 3,
    refillPerSecond: 1,
    clock: () => now,
  });
  limiter.take("old");
  now = 20 * 60 * 1000;
  limiter.take("new");
  limiter.prune(10 * 60 * 1000);
  assert.equal(limiter.buckets.has("old"), false);
  assert.equal(limiter.buckets.has("new"), true);
});

test("proxy headers are ignored unless explicitly trusted", () => {
  const req = {
    socket: { remoteAddress: "::ffff:127.0.0.1" },
    headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
  };
  assert.equal(clientAddress(req), "127.0.0.1");
  assert.equal(clientAddress(req, { trustProxy: "forwarded" }), "203.0.113.9");

  const cloudflare = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: {
      "cf-connecting-ip": "198.51.100.4",
      "x-forwarded-for": "10.1.1.1",
    },
  };
  assert.equal(
    clientAddress(cloudflare, { trustProxy: "cloudflare" }),
    "198.51.100.4",
  );
  assert.equal(normalizeAddress("::ffff:192.168.1.4"), "192.168.1.4");
  assert.equal(proxyMode({ PINO_TRUST_PROXY: "cloudflare" }), "cloudflare");
  assert.equal(proxyMode({}), "off");
});

test("HTTPS is inferred from the trusted proxy only", () => {
  const req = {
    socket: {},
    headers: { "x-forwarded-proto": "https" },
  };
  assert.equal(requestIsSecure(req), false);
  assert.equal(requestIsSecure(req, { trustProxy: "forwarded" }), true);
  assert.equal(requestIsSecure(req, { force: true }), true);
});

test("only loopback hosts are valid admin bindings", () => {
  for (const host of ["127.0.0.1", "::1", "localhost", "127.0.0.42"]) {
    assert.equal(isLoopbackHost(host), true, host);
  }
  for (const host of ["0.0.0.0", "10.0.0.5", "example.com", ""]) {
    assert.equal(isLoopbackHost(host), false, host);
  }
});

test("the CSP uses a nonce rather than unsafe-inline scripts", () => {
  const policy = contentSecurityPolicy("abc123", { secure: true });
  assert.match(policy, /script-src 'self' 'nonce-abc123'/);
  assert.doesNotMatch(policy, /script-src[^;]*unsafe-inline/);
  assert.match(policy, /upgrade-insecure-requests/);
  assert.doesNotMatch(contentSecurityPolicy("abc123"), /upgrade-insecure-requests/);
});

test("the CSP allows GLB blob textures and the video embed without opening the rest", () => {
  const policy = contentSecurityPolicy("abc123");
  assert.match(policy, /connect-src 'self' blob:/);
  assert.match(policy, /img-src[^;]*blob:[^;]*https:\/\/i\.ytimg\.com/);
  assert.match(policy, /frame-src https:\/\/www\.youtube-nocookie\.com/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.doesNotMatch(policy, /connect-src[^;]*\*/);
});

test("nonces are added to script and style blocks, never to closing tags", () => {
  const html = "<style>a{}</style><script>x()</script></script>";
  const out = addNonce(html, "n1");
  assert.match(out, /<style nonce="n1">/);
  assert.match(out, /<script nonce="n1">/);
  assert.match(out, /<\/script><\/script>/);
});
