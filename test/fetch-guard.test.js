import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertPublicHost,
  isAllowedHost,
  isPrivateAddress,
  isPrivateHost,
} from "../src/fetch-page.js";

test("loopback, private, link-local and reserved addresses are refused", () => {
  const privateAddresses = [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.10",
    "169.254.1.1",
    "0.0.0.0",
    "100.64.0.1",
    "198.18.0.1",
    "224.0.0.1",
    "::",
    "::1",
    "fe80::1",
    "febf::1",
    "fec0::1",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:192.168.0.5",
  ];
  for (const address of privateAddresses) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of [
    "93.184.216.34",
    "1.1.1.1",
    "2606:2800:220:1:248:1893:25c8:1946",
  ]) {
    assert.equal(isPrivateAddress(address), false, address);
  }
});

test("private hostnames never become fetch targets", () => {
  for (const host of [
    "localhost",
    "api.localhost",
    "printer.local",
    "metadata.internal",
    "127.0.0.1",
    "10.0.0.9",
    "192.168.0.1",
    "intranet",
  ]) {
    assert.equal(isPrivateHost(host), true, host);
    assert.equal(isAllowedHost(host), false, host);
  }
  assert.equal(isAllowedHost("en.wikipedia.org"), true);
});

test("a public name resolving to loopback is rejected (DNS rebinding)", async () => {
  await assert.rejects(
    assertPublicHost("evil.example", async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]),
    /private address/,
  );
});

test("a public name resolving only to public addresses is allowed", async () => {
  const host = await assertPublicHost("example.com", async () => [
    { address: "93.184.216.34", family: 4 },
  ]);
  assert.equal(host, "example.com");
});

test("a private name is refused before DNS is consulted", async () => {
  let called = false;
  const resolver = async () => {
    called = true;
    return [{ address: "93.184.216.34", family: 4 }];
  };
  await assert.rejects(assertPublicHost("localhost", resolver), /not a site/);
  assert.equal(called, false);
});
