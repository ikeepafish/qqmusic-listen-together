import assert from "node:assert/strict";
import test from "node:test";
import {
  _setDnsResolverForTest,
  checkUrl,
  isPrivateIp,
  NetError,
  planRedirect,
  resolveSafely,
} from "./net.ts";

test("isPrivateIp blocks loopback, RFC1918, link-local, CGNAT, IPv6 ULA, and IPv4-mapped IPv6", () => {
  for (const blocked of [
    "127.0.0.1",
    "0.0.0.0",
    "10.0.0.8",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "::1",
    "::",
    "fe80::1",
    "fd00::1234",
    "::ffff:127.0.0.1",
    "::ffff:7f00:0001",
    "::ffff:192.168.0.1",
  ]) {
    assert.equal(isPrivateIp(blocked), true, `expected ${blocked} to be private/blocked`);
  }

  for (const pub of ["1.1.1.1", "8.8.8.8", "172.15.0.1", "172.32.0.1", "2606:4700:4700::1111"]) {
    assert.equal(isPrivateIp(pub), false, `expected ${pub} to be public`);
  }
});

test("checkUrl enforces HTTPS, QQ domain allowlist, and blocks embedded credentials", () => {
  assert.equal(checkUrl("https://u.y.qq.com/cgi-bin/musicu.fcg", { credentialed: true }).hostname, "u.y.qq.com");
  assert.equal(checkUrl("https://y.gtimg.cn/music/photo_new/a.jpg", { credentialed: false }).hostname, "y.gtimg.cn");

  assert.throws(() => checkUrl("http://u.y.qq.com/cgi-bin/musicu.fcg", { credentialed: false }), (err: unknown) =>
    err instanceof NetError && err.code === "bad_protocol",
  );
  assert.throws(() => checkUrl("https://evil.example.com/steal", { credentialed: false }), (err: unknown) =>
    err instanceof NetError && err.code === "blocked_host",
  );
  assert.throws(() => checkUrl("https://user:pass@u.y.qq.com/", { credentialed: false }), (err: unknown) =>
    err instanceof NetError && err.code === "bad_url",
  );

  // Custom host allowed ONLY when allowCustomHost=true (optional Listen Model)
  assert.equal(
    checkUrl("https://api.openai.com/v1/chat/completions", { credentialed: true, allowCustomHost: true }).hostname,
    "api.openai.com",
  );
});

test("resolveSafely blocks DNS resolution to private IPs unless allowPrivate is enabled", async () => {
  _setDnsResolverForTest(async () => [{ address: "127.0.0.1", family: 4 }]);
  try {
    await assert.rejects(
      resolveSafely("u.y.qq.com"),
      (err: unknown) => err instanceof NetError && err.code === "blocked_address",
    );
    const allowed = await resolveSafely("localhost-model.internal", { allowPrivate: true });
    assert.equal(allowed[0]!.address, "127.0.0.1");
  } finally {
    _setDnsResolverForTest();
  }
});

test("planRedirect blocks HTTPS downgrade, cross-host body redirect, and strips credentials cross-origin", () => {
  const start = new URL("https://isure.stream.qqmusic.qq.com/track.mp3");
  assert.throws(
    () => planRedirect(start, "http://isure.stream.qqmusic.qq.com/track.mp3", {}, { credentialed: false }),
    (err: unknown) => err instanceof NetError && err.code === "bad_redirect",
  );
  assert.throws(
    () => planRedirect(start, "https://evil.example.com/track.mp3", {}, { credentialed: false }),
    (err: unknown) => err instanceof NetError && err.code === "blocked_host",
  );

  const redirected = planRedirect(
    start,
    "https://dl.stream.qqmusic.qq.com/track.mp3",
    { cookie: "secret=1", authorization: "Bearer x", accept: "*/*" },
    { credentialed: false },
  );
  assert.equal(redirected.headers.cookie, undefined);
  assert.equal(redirected.headers.authorization, undefined);
  assert.equal(redirected.headers.accept, "*/*");
});
