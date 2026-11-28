// The Pages Function: what it will and won't fetch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "../functions/api/fetch.js";
import { fetchSecurityTxt, allowedUrl, MAX_BYTES } from "../functions/_lib/fetch-file.js";
import { fakeFetch } from "./fake-web.mjs";

const call = async (domain, headers = {}, asked = []) => {
  const r = await handle(new Request(`https://securitytxt.kimberly-wood.com/api/fetch?domain=${encodeURIComponent(domain)}`, { headers }), { fetch: fakeFetch(asked) });
  return { status: r.status, body: await r.json(), headers: r.headers };
};

test("fetches both paths over https, and follows a same-site redirect", async () => {
  const asked = [];
  const { status, body, headers } = await call("good.example.com", {}, asked);
  assert.equal(status, 200);
  assert.equal(headers.get("cache-control"), "no-store");
  assert.equal(body.attempts[0].status, 200);
  assert.match(body.attempts[0].text, /Contact: mailto:security@good.example.com/);
  assert.equal(body.attempts[1].url, "https://good.example.com/.well-known/security.txt");
  assert.equal(body.attempts[1].chain[0].status, 301);
  assert.ok(asked.every((a) => a.init.redirect === "manual" && a.url.startsWith("https://good.example.com/")));
});

test("refuses private names, IP addresses and ports before fetching anything", async () => {
  for (const d of ["localhost", "127.0.0.1", "192.168.1.1", "intranet.local", "metadata.google.internal", "example.com:8080", "a@b.com", ""]) {
    const asked = [];
    const { status, body } = await call(d, {}, asked);
    assert.equal(status, 400, d);
    assert.equal(body.error, "bad-domain");
    assert.equal(asked.length, 0, `${d} fetched nothing`);
  }
});

test("won't follow a redirect to http, an IP address or a private name", async () => {
  const asked = [];
  const { body } = await call("private.example.com", {}, asked);
  assert.equal(body.attempts[0].error, "redirect-refused");
  assert.equal(body.attempts[1].error, "redirect-refused");
  assert.equal(asked.length, 2, "only the two starting addresses were fetched");
  assert.equal(allowedUrl("https://127.0.0.1/x"), null);
  assert.equal(allowedUrl("https://example.com:8443/x"), null);
  assert.equal(allowedUrl("https://user:pw@example.com/x"), null);
  assert.equal(allowedUrl("http://example.com/x"), null);
  assert.equal(allowedUrl("/.well-known/security.txt", "https://example.com/security.txt").href, "https://example.com/.well-known/security.txt");
});

test("follows a redirect to another public domain, and says where it ended", async () => {
  const { body } = await call("moved.example.com");
  assert.equal(body.attempts[0].url, "https://other.example.net/.well-known/security.txt");
  assert.equal(body.attempts[0].chain[0].url, "https://moved.example.com/.well-known/security.txt");
});

test("stops after three redirects", async () => {
  let n = 0;
  const loop = async (url) => new Response("", { status: 302, headers: { location: `https://loop.example.com/${++n}` } });
  const r = await fetchSecurityTxt("loop.example.com", { fetch: loop });
  assert.equal(r.attempts[0].error, "too-many-redirects");
});

test("reads at most 32 KiB", async () => {
  const big = "Contact: mailto:a@big.example.com\n" + "#".repeat(100000);
  const r = await fetchSecurityTxt("big.example.com", { fetch: async () => new Response(big, { status: 200, headers: { "content-type": "text/plain" } }) });
  assert.equal(r.attempts[0].truncated, true);
  assert.equal(new TextEncoder().encode(r.attempts[0].text).length, MAX_BYTES);
});

test("network errors are fixed words, never the error's message", async () => {
  const r = await fetchSecurityTxt("down.example.com", { fetch: async () => { throw new Error("getaddrinfo ENOTFOUND 10.1.2.3 secret detail"); } });
  assert.equal(r.attempts[0].error, "unreachable");
  assert.ok(!JSON.stringify(r).includes("10.1.2.3"));
  // What fetch() throws when AbortSignal.timeout() fires.
  const t = await fetchSecurityTxt("slow.example.com", { fetch: async () => { throw new DOMException("The operation timed out.", "TimeoutError"); } });
  assert.equal(t.attempts[0].error, "timeout");
});

test("refuses requests made from another site's page", async () => {
  const { status } = await call("good.example.com", { "sec-fetch-site": "cross-site" });
  assert.equal(status, 403);
  const same = await call("good.example.com", { "sec-fetch-site": "same-origin" });
  assert.equal(same.status, 200);
  const r = await handle(new Request("https://x/api/fetch?domain=good.example.com", { method: "POST" }), { fetch: fakeFetch() });
  assert.equal(r.status, 405);
});

test("the function refuses every IP form and private suffix itself, not only the page", async () => {
  for (const d of ["0x7f000001", "0x7f.0.0.1", "2130706433", "017700000001", "127.1", "[::1]", "::ffff:7f00:1", "169.254.169.254", "fd00::1", "kubernetes.default.svc", "169.254.169.254.nip.io", "10-0-0-1.sslip.io", "app.lvh.me", "printer.home.arpa", "x.onion", "a.localdomain", "EXAMPLE.com.", "exa mple.com", "example.com/../x", "example.com?x", "example.com#x"]) {
    const asked = [];
    const { status } = await call(d, {}, asked);
    assert.equal(status, 400, d);
    assert.equal(asked.length, 0, d);
  }
});

test("redirects: each hop is checked, relative and protocol-relative targets resolve safely", async () => {
  for (const loc of ["http://good.example.com/x", "https://10.0.0.1/x", "https://[::1]/x", "https://good.example.com:8443/x", "https://a:b@good.example.com/x", "//localhost/x", "https://169.254.169.254/latest/meta-data/", "javascript:alert(1)", "file:///etc/passwd", "https://metadata.google.internal/"]) {
    const asked = [];
    const f = async (url) => { asked.push(url); return new Response("", { status: 302, headers: { location: loc } }); };
    const r = await fetchSecurityTxt("hop.example.com", { fetch: f });
    assert.equal(r.attempts[0].error, "redirect-refused", loc);
    assert.equal(asked.length, 2, `${loc}: nothing fetched after the refused redirect`);
  }
  assert.equal(allowedUrl("//other.example.org/x", "https://a.example.com/").href, "https://other.example.org/x");
});

test("only GET to the two fixed paths, with no cookies or credentials of the visitor", async () => {
  const asked = [];
  await call("good.example.com", { cookie: "session=secret", authorization: "Bearer x" }, asked);
  for (const a of asked) {
    assert.ok(/^https:\/\/good\.example\.com\/(\.well-known\/)?security\.txt$/.test(a.url), a.url);
    assert.equal(a.init.method, "GET");
    assert.equal(a.init.headers.cookie, undefined);
    assert.equal(a.init.headers.authorization, undefined);
  }
});

test("a 3xx without Location, odd statuses and a missing body are handled", async () => {
  const r = await fetchSecurityTxt("odd.example.com", { fetch: async (url) => new Response(null, { status: url.endsWith("/.well-known/security.txt") ? 304 : 204 }) });
  assert.equal(r.attempts[0].status, 304);
  assert.equal(r.attempts[1].status, 204);
  assert.equal(r.attempts[0].text, undefined);
});

test("bytes that aren't UTF-8 are flagged, not trusted", async () => {
  const r = await fetchSecurityTxt("latin.example.com", { fetch: async () => new Response(new Uint8Array([0x43, 0x3a, 0x20, 0xe9, 0xff, 0x0a]), { status: 200, headers: { "content-type": "text/plain" } }) });
  assert.equal(r.attempts[0].utf8, false);
});

test("a slow chain of redirects stops at the overall limit", async () => {
  let n = 0;
  const slow = async () => { await new Promise((r) => setTimeout(r, 40)); return new Response("", { status: 302, headers: { location: `https://slow.example.com/${++n}` } }); };
  const r = await fetchSecurityTxt("slow.example.com", { fetch: slow, totalMs: 60 });
  assert.equal(r.attempts[0].error, "timeout");
});
