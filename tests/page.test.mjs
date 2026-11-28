// End-to-end: the real page in Chromium, under the real Content Security Policy,
// with the real function answering from the fake web in tests/fake-web.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startServer } from "./serve.mjs";

let server, browser, base;
const cspErrors = [];
const outside = [];

before(async () => {
  ({ server, url: base } = await startServer(0, { fakeWeb: true }));
  // CHROMIUM_PATH lets a machine use a Chromium it already has.
  browser = await chromium.launch({ channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined });
});
after(async () => {
  if (browser) await browser.close();
  if (server) server.close();
});

async function openPage(path = "") {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"], acceptDownloads: true });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) cspErrors.push(`${path}: ${m.text()}`); });
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin === new URL(base).origin) return route.continue();
    outside.push(u.href);
    return route.abort();
  });
  await page.goto(base + path);
  return { page, ctx };
}

async function checkDomain(page, domain) {
  await page.fill("#domain", domain);
  await page.click("#check button[type=submit]");
  await page.waitForSelector("#results .verdict");
  return (await page.textContent("#verdict-h, #results .verdict-label")).trim();
}

test("a good file reads as set up correctly, and the link to the check works", async () => {
  const { page, ctx } = await openPage();
  assert.equal(await checkDomain(page, "https://GOOD.example.com/"), "Set up correctly");
  assert.equal(await page.locator("text=Fix it in the generator").count(), 0, "nothing to fix on a good file");
  assert.equal(await page.locator("text=Edit or renew it").count(), 1);
  assert.equal(await page.locator(".chip", { hasText: /^Fix$/ }).count(), 0, "a good file shows no Fix chips");
  assert.equal(await page.inputValue("#domain"), "good.example.com");
  assert.match(page.url(), /\?d=good\.example\.com$/);
  assert.match(await page.textContent("pre.file"), /Contact: mailto:security@good\.example\.com/);
  await page.click("text=Copy link to this check");
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /\?d=good\.example\.com$/);
  await ctx.close();
  const again = await openPage("?d=good.example.com");
  await again.page.waitForSelector("#results .verdict");
  assert.equal((await again.page.textContent("#verdict-h")).trim(), "Set up correctly");
  await again.ctx.close();
});

test("no file, a site that answers every path with its home page, an expired file, a broken file", async () => {
  const { page, ctx } = await openPage();
  assert.equal(await checkDomain(page, "none.example.com"), "No security.txt yet");
  assert.equal(await page.locator("text=Write one now").count(), 1);
  assert.equal(await checkDomain(page, "spa.example.com"), "No security.txt yet");
  assert.match(await page.textContent("#results"), /web page, not a security\.txt file/);
  assert.equal(await checkDomain(page, "old.example.com"), "Out of date");
  assert.equal(await checkDomain(page, "bad.example.com"), "Not valid yet");
  const text = await page.textContent("#results");
  assert.match(text, /Contact is missing mailto:/);
  assert.match(text, /Line 2 isn't a field/);
  assert.match(text, /No Expires/);
  await ctx.close();
});

test("a hostile file is shown as text and never runs", async () => {
  const { page, ctx } = await openPage();
  await checkDomain(page, "evil.example.com");
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.equal(await page.locator("#results img, #results script").count(), 0);
  assert.match(await page.textContent("pre.file"), /<script>window\.__pwned=1<\/script>/);
  await ctx.close();
});

test("a rate-limited check says to wait, in plain words", async () => {
  const { page, ctx } = await openPage();
  await checkDomain(page, "ratelimited.example.com");
  assert.match(await page.textContent("#results"), /Wait ten seconds and try again/);
  await ctx.close();
});

test("private names are refused before anything is fetched", async () => {
  const { page, ctx } = await openPage();
  await page.fill("#domain", "localhost");
  await page.click("#check button[type=submit]");
  assert.match(await page.textContent("#status"), /doesn't look like a public domain/);
  const api = await page.evaluate(async () => (await fetch("/api/fetch?domain=127.0.0.1")).status);
  assert.equal(api, 400);
  await ctx.close();
});

test("the generator writes a file, fills from a checked one, and refuses mistakes", async () => {
  const { page, ctx } = await openPage();
  assert.equal(await page.isDisabled("#g-copy"), true, "nothing to copy without a contact");
  await page.fill("#g-contacts", "security@mine.example.com");
  await page.fill("#g-languages", "en");
  const out = await page.textContent("#g-output");
  assert.match(out, /^Contact: mailto:security@mine\.example\.com\nExpires: \d{4}-\d{2}-\d{2}T00:00:00Z\nPreferred-Languages: en\n$/);
  assert.equal(await page.isDisabled("#g-copy"), false);
  await page.click("#g-copy");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), out);
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#g-download")]);
  assert.equal(download.suggestedFilename(), "security.txt");

  await page.fill("#g-policy", "http://mine.example.com/policy");
  assert.match(await page.textContent("#g-problems"), /must be a full https:\/\/ address/);
  assert.equal(await page.isDisabled("#g-download"), true);

  await checkDomain(page, "old.example.com");
  await page.click("text=Fix it in the generator");
  assert.equal(await page.inputValue("#g-contacts"), "mailto:a@old.example.com");
  assert.equal(await page.inputValue("#g-canonical"), "https://old.example.com/.well-known/security.txt");
  assert.equal(await page.isDisabled("#g-copy"), false, "an expired file gets a fresh date");
  await ctx.close();
});

test("no Content Security Policy errors, and nothing loaded from anywhere else", () => {
  assert.deepEqual(cspErrors, []);
  assert.deepEqual(outside, []);
});
