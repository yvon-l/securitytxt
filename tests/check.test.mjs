// The parser, the checks and the generator, against known files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "../site/src/parse.js";
import { check, looksFound, parseExpires } from "../site/src/check.js";
import { build, fromParsed, defaultExpiry, normaliseContact } from "../site/src/generate.js";
import { cleanDomain, isCheckable } from "../site/src/domain.js";
import { GOOD } from "./fake-web.mjs";

const NOW = new Date("2026-11-28T12:00:00Z");
const ok = (text, extra = {}) => ({ url: "https://x.example.com/.well-known/security.txt", chain: [], status: 200, contentType: "text/plain; charset=utf-8", text, utf8: true, ...extra });
const none = { url: "https://x.example.com/security.txt", chain: [], status: 404, contentType: "" };
const run = (text, extra) => check({ domain: "x.example.com", attempts: [ok(text, extra), none] }, NOW);
const titles = (r) => r.findings.map((f) => f.title);
const FILE = "Contact: mailto:security@x.example.com\nExpires: 2027-06-01T00:00:00Z\nCanonical: https://x.example.com/.well-known/security.txt\nPolicy: https://x.example.com/policy\n";

test("domains: cleans what people paste and refuses private or odd names", () => {
  assert.equal(cleanDomain("https://Example.COM/path?x=1"), "example.com");
  assert.equal(cleanDomain("example.com."), "example.com");
  for (const bad of ["localhost", "127.0.0.1", "10.0.0.1", "intranet.local", "printer.home.arpa", "a.internal", "example.com:8443", "user@example.com", "[::1]", "single", "-bad.com", "x.onion", "", "a..b.com"]) {
    assert.equal(cleanDomain(bad), null, bad);
  }
  assert.ok(isCheckable("xn--bcher-kva.ch"), "punycode allowed");
  assert.ok(!isCheckable("www.example"), "reserved test names refused");
});

test("parse: fields, comments, case-insensitive names, CRLF", () => {
  const p = parse("# hi\r\ncontact: mailto:a@b.com\r\nEXPIRES: 2027-01-01T00:00:00Z\r\n\r\nX-Thing: y\r\n");
  assert.deepEqual(p.fields.map((f) => [f.name, f.value, f.line]), [["Contact", "mailto:a@b.com", 2], ["Expires", "2027-01-01T00:00:00Z", 3], ["X-Thing", "y", 5]]);
  assert.equal(p.fields[2].known, false);
  assert.equal(p.problems.length, 0);
});

test("parse: a signed file is read from inside the signature, dash-escaping removed", () => {
  const signed = "-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA256\n\nContact: mailto:a@b.com\n- Expires: 2027-01-01T00:00:00Z\n-----BEGIN PGP SIGNATURE-----\n\nabc\n-----END PGP SIGNATURE-----\n";
  const p = parse(signed);
  assert.equal(p.signed, true);
  assert.equal(p.signatureComplete, true);
  assert.deepEqual(p.fields.map((f) => f.name), ["Contact", "Expires"]);
  const cut = parse("-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA256\n\nContact: mailto:a@b.com\n");
  assert.equal(cut.problems[0].kind, "signature-incomplete");
});

test("a correct file is set up correctly", () => {
  const r = run(FILE);
  assert.equal(r.verdict, "good");
  assert.equal(r.label, "Set up correctly");
  assert.ok(!r.findings.some((f) => ["broken", "risk", "work"].includes(f.status)), JSON.stringify(r.findings));
});

test("the test site's GOOD file passes too", () => {
  const r = check({ domain: "good.example.com", attempts: [{ ...ok(GOOD), url: "https://good.example.com/.well-known/security.txt" }, none] }, new Date());
  assert.equal(r.verdict, "good");
});

test("missing Contact or Expires is not valid", () => {
  assert.equal(run("Expires: 2027-06-01T00:00:00Z\n").verdict, "risk");
  assert.ok(titles(run("Expires: 2027-06-01T00:00:00Z\n")).includes("No Contact"));
  assert.ok(titles(run("Contact: mailto:a@x.example.com\n")).includes("No Expires"));
});

test("contacts: mailto, tel and https are fine; bare emails and http are not", () => {
  const r = run("Contact: security@x.example.com\nContact: http://x.example.com/report\nContact: tel:+15551234567\nContact: https://x.example.com/r\nContact: phone\nExpires: 2027-06-01T00:00:00Z\n");
  const t = titles(r);
  assert.ok(t.includes("Contact is missing mailto:"));
  assert.ok(t.includes("Contact page isn't https"));
  assert.ok(t.includes("Contact isn't a usable address"));
  assert.equal(r.findings.filter((f) => f.title === "Contact" && f.status === "good").length, 2);
});

test("expires: past, too far, soon, bad format, twice", () => {
  assert.equal(run("Contact: mailto:a@x.example.com\nExpires: 2026-01-01T00:00:00Z\n").label, "Out of date");
  const far = run("Contact: mailto:a@x.example.com\nExpires: 2029-01-01T00:00:00Z\n");
  assert.ok(titles(far).includes("Expires is more than a year away"));
  assert.equal(far.verdict, "good", "a long expiry is worth tidying, not a gap");
  assert.ok(titles(run("Contact: mailto:a@x.example.com\nExpires: 2026-12-03T00:00:00Z\n")).includes("Expires soon"));
  const monthly = run("Contact: mailto:a@x.example.com\nExpires: 2026-12-28T00:19:43z\n");
  assert.equal(monthly.verdict, "good", "a file renewed every month is fine with a few weeks left");
  assert.ok(titles(run("Contact: mailto:a@x.example.com\nExpires: 01/06/2027\n")).includes("Expires isn't a valid date"));
  assert.ok(titles(run("Contact: mailto:a@x.example.com\nExpires: 2027-06-01T00:00:00Z\nExpires: 2027-07-01T00:00:00Z\n")).includes("Expires appears more than once"));
  assert.equal(parseExpires("2027-06-01T00:00:00+02:00").toISOString(), "2027-05-31T22:00:00.000Z");
  assert.equal(parseExpires("2027-06-01"), null);
});

test("canonical must list where the file was found", () => {
  const r = run("Contact: mailto:a@x.example.com\nExpires: 2027-06-01T00:00:00Z\nCanonical: https://someone-else.example.org/.well-known/security.txt\n");
  assert.ok(titles(r).includes("Canonical doesn't list this address"));
  assert.equal(r.verdict, "work");
});

test("lines that aren't fields, http links, keys pasted in, bad language tags", () => {
  const r = run("Contact: mailto:a@x.example.com\nExpires: 2027-06-01T00:00:00Z\nthis is prose\nPolicy: http://x.example.com/p\nEncryption: -----BEGIN PGP PUBLIC KEY BLOCK-----\nPreferred-Languages: en, english\nPreferred-Languages: nl\n");
  const t = titles(r);
  assert.ok(t.includes("Line 3 isn't a field"));
  assert.ok(t.includes("Policy isn't an https link"));
  assert.ok(t.includes("Encryption holds a key, not a link"));
  assert.ok(t.includes("Preferred-Languages has a value that isn't a language tag"));
  assert.ok(t.includes("Preferred-Languages appears more than once"));
  assert.equal(r.verdict, "risk");
});

test("served wrong: html content type, no charset, not utf-8, too big", () => {
  assert.ok(titles(run(FILE, { contentType: "application/octet-stream" })).includes("Not served as plain text"));
  const noCharset = run(FILE, { contentType: "text/plain" });
  assert.ok(titles(noCharset).includes("No charset in the content type"));
  assert.equal(noCharset.verdict, "good");
  assert.ok(titles(run(FILE, { utf8: false })).includes("Not valid UTF-8"));
  assert.ok(titles(run(FILE, { truncated: true })).includes("Very large file"));
});

test("a web page answering every path isn't a security.txt", () => {
  assert.equal(looksFound(ok("<!doctype html><title>Home</title>", { contentType: "text/html" })), false);
  assert.equal(looksFound(ok("just some text")), false);
  const r = check({ domain: "x.example.com", attempts: [ok("<html></html>", { contentType: "text/html" }), ok("<html></html>", { contentType: "text/html" })] }, NOW);
  assert.equal(r.verdict, "missing");
  assert.match(r.findings[0].detail, /web page, not a security.txt/);
});

test("a site that doesn't answer at all isn't reported as having no file", () => {
  const r = check({ domain: "proton.com", attempts: [{ error: "timeout", chain: [] }, { error: "unreachable", chain: [] }] }, NOW);
  assert.equal(r.verdict, "unreachable");
  assert.equal(r.label, "Couldn't reach this site");
  assert.match(r.findings[0].detail, /in your own browser/);
  // A 404 on one address and no answer on the other is still "no file".
  const m = check({ domain: "x.example.com", attempts: [{ error: "timeout", chain: [] }, { status: 404, chain: [] }] }, NOW);
  assert.equal(m.verdict, "missing");
});

test("only at /security.txt, and a redirect to another domain", () => {
  const legacy = check({ domain: "x.example.com", attempts: [none, { ...ok(FILE), url: "https://x.example.com/security.txt" }] }, NOW);
  assert.ok(titles(legacy).includes("Only at the old location"));
  const moved = check({ domain: "x.example.com", attempts: [{ ...ok("Contact: mailto:a@y.example.net\nExpires: 2027-06-01T00:00:00Z\n"), url: "https://y.example.net/.well-known/security.txt", chain: [{ url: "https://x.example.com/.well-known/security.txt", status: 302 }] }, none] }, NOW);
  assert.ok(titles(moved).includes("Served from another domain"));
});

test("generator: builds a valid file that checks as correct", () => {
  const { text, problems } = build({ contacts: "security@x.example.com\n+1 555 123 4567", expires: "2027-06-01", languages: "en, nl", canonical: "https://x.example.com/.well-known/security.txt", policy: "https://x.example.com/policy", encryption: "", acknowledgments: "", hiring: "" }, NOW);
  assert.deepEqual(problems, []);
  assert.equal(text, "Contact: mailto:security@x.example.com\nContact: tel:+15551234567\nExpires: 2027-06-01T00:00:00Z\nPreferred-Languages: en, nl\nCanonical: https://x.example.com/.well-known/security.txt\nPolicy: https://x.example.com/policy\n");
  assert.equal(run(text).verdict, "good");
});

test("generator: refuses what the checker would reject", () => {
  const { problems } = build({ contacts: "", expires: "2025-01-01", languages: "english", canonical: "http://x.example.com/", policy: "", encryption: "the key", acknowledgments: "", hiring: "" }, NOW);
  assert.equal(problems.length, 5, problems.join("\n"));
  assert.ok(build({ contacts: "a@b.com", expires: "2028-06-01" }, NOW).problems.some((p) => /less than a year/.test(p)));
  assert.equal(normaliseContact("https://x/r"), "https://x/r");
});

test("generator: fills from a checked file with a fresh expiry", () => {
  const f = fromParsed(parse(FILE), "x.example.com", NOW);
  assert.equal(f.contacts, "mailto:security@x.example.com");
  assert.equal(f.expires, defaultExpiry(NOW));
  assert.equal(f.canonical, "https://x.example.com/.well-known/security.txt");
  assert.deepEqual(build(f, NOW).problems, []);
});

test("this site's own security.txt is valid and not about to expire", () => {
  const text = readFileSync(new URL("../site/.well-known/security.txt", import.meta.url), "utf8");
  const r = check({ domain: "securitytxt.kimberly-wood.com", attempts: [{ ...ok(text), url: "https://securitytxt.kimberly-wood.com/.well-known/security.txt" }, none] }, new Date());
  assert.equal(r.verdict, "good", "update Expires in site/.well-known/security.txt: " + JSON.stringify(r.findings.filter((f) => f.status !== "good" && f.status !== "info")));
  assert.ok(!titles(r).includes("Expires soon"), "update Expires in site/.well-known/security.txt");
});

test("hardening: impossible dates, spaces in contacts and links, case in Canonical", () => {
  assert.equal(parseExpires("2027-02-30T00:00:00Z"), null);
  assert.equal(parseExpires("2027-06-30T23:59:60Z"), null);
  assert.equal(parseExpires("2028-02-29T00:00:00Z").toISOString(), "2028-02-29T00:00:00.000Z");
  assert.ok(titles(run("Contact: tel:+1 555 123 4567\nExpires: 2027-06-01T00:00:00Z\n")).includes("Contact has a space in it"));
  assert.ok(titles(run("Contact: https://x.example.com/a b\nExpires: 2027-06-01T00:00:00Z\n")).includes("Contact has a space in it"));
  assert.ok(titles(run("Contact: mailto:a@x.example.com\nExpires: 2027-06-01T00:00:00Z\nPolicy: https://x.example.com/a b\n")).includes("Policy isn't an https link"));
  assert.equal(run("Contact: tel:+1-555-123-4567\nExpires: 2027-06-01T00:00:00Z\n").verdict, "good");
  assert.equal(run("Contact: mailto:a@x.example.com\nExpires: 2027-06-01T00:00:00Z\nCanonical: https://X.EXAMPLE.COM:443/.well-known/security.txt\n").verdict, "good");
});

test("hardening: a space before the colon or at the start of a line gets a hint", () => {
  const r = run("Contact : mailto:a@x.example.com\n Expires: 2027-06-01T00:00:00Z\n");
  assert.match(r.findings.find((f) => f.title === "Line 1 isn't a field").detail, /space before the colon/);
  assert.match(r.findings.find((f) => f.title === "Line 2 isn't a field").detail, /starts with a space/);
});

test("hardening: things that aren't links never pass as links", () => {
  for (const v of ["javascript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd", "ftp://x.example.com/p", "//x.example.com/p", "https:/x", ""]) {
    const r = run(`Contact: ${v}\nExpires: 2027-06-01T00:00:00Z\nPolicy: ${v}\n`);
    assert.equal(r.verdict, "risk", v);
  }
});

test("hardening: accented domains become punycode; hidden characters and private suffixes are refused", () => {
  assert.equal(cleanDomain("bücher.de"), "xn--bcher-kva.de");
  assert.equal(cleanDomain("example.co​"), null);
  assert.equal(cleanDomain("exa‮mple.com"), null);
  for (const d of ["kubernetes.default.svc", "box.localdomain", "0x7f.0.0.1", "2130706433", "017700000001", "127.1", "[::ffff:127.0.0.1]", "%6c%6f%63%61%6c%68%6f%73%74", "example.com\\@evil.com", "under_score.com", "x".repeat(64) + ".com"]) {
    assert.equal(cleanDomain(d), null, d);
  }
});
