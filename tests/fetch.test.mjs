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
