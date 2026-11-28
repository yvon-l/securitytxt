// Wires the page together.
import { cleanDomain } from "./domain.js";
import { check } from "./check.js";
import { build, defaultExpiry, fromParsed } from "./generate.js";
import { renderResult, renderError, copyText, el } from "./render.js";
import { DAY } from "./check.js";

const $ = (id) => document.getElementById(id);
const FIELDS = ["contacts", "expires", "languages", "canonical", "policy", "encryption", "acknowledgments", "hiring"];
let running = false;

function setStatus(text) { $("status").textContent = text; }

async function runCheck(raw, { push = true } = {}) {
  const domain = cleanDomain(raw);
  const results = $("results");
  if (!domain) {
    setStatus("That doesn't look like a public domain. Try something like example.com.");
    results.replaceChildren();
    return;
  }
  if (running) return;
  running = true;
  $("domain").value = domain;
  setStatus(`Checking ${domain}…`);
  results.replaceChildren();
  results.setAttribute("aria-busy", "true");
  try {
    const res = await fetch(`/api/fetch?domain=${encodeURIComponent(domain)}`, { headers: { accept: "application/json" } });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) {
      renderError(results, domain, res.status === 400 ? "That isn't a domain this page can check." : res.status === 429 ? "That's a lot of checks in a few seconds. Wait ten seconds and try again." : "The check didn't finish. Try again in a moment.");
      setStatus("");
      return;
    }
    const result = check(data);
    renderResult(results, result, { onEdit: (r) => editFrom(r) });
    setStatus(`Checked ${domain}.`);
    if (push) history.replaceState(null, "", `?d=${encodeURIComponent(domain)}`);
    const h = results.querySelector("h2");
    if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: false }); }
  } catch {
    renderError(results, domain, "The check didn't finish. Try again in a moment.");
    setStatus("");
  } finally {
    results.removeAttribute("aria-busy");
    running = false;
  }
}

function readForm() {
  const f = {};
  for (const k of FIELDS) f[k] = $(`g-${k}`).value;
  return f;
}

function writeForm(values) {
  for (const k of FIELDS) if (k in values) $(`g-${k}`).value = values[k];
  update();
}

function update() {
  const { text, problems } = build(readForm());
  $("g-output").textContent = text;
  const list = $("g-problems");
  list.replaceChildren(...problems.map((p) => el("li", { text: p })));
  list.hidden = !problems.length;
  const ok = !problems.length;
  $("g-copy").disabled = !ok;
  $("g-download").disabled = !ok;
  $("g-ready").textContent = ok ? "Ready to publish." : "Fix the items above first.";
}

function editFrom(result) {
  const domain = result.domain;
  if (result.parsed) writeForm(fromParsed(result.parsed, domain));
  else writeForm({ contacts: "", expires: defaultExpiry(), canonical: `https://${domain}/.well-known/security.txt`, languages: "en", policy: "", encryption: "", acknowledgments: "", hiring: "" });
  $("g-where").textContent = `https://${domain}/.well-known/security.txt`;
  $("generator").scrollIntoView({ behavior: "smooth", block: "start" });
  $("g-contacts").focus({ preventScroll: true });
}

function download() {
  const blob = new Blob([$("g-output").textContent], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: "security.txt" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function init() {
  $("check").addEventListener("submit", (e) => { e.preventDefault(); runCheck($("domain").value); });
  const exp = $("g-expires");
  const today = new Date();
  exp.min = new Date(today.getTime() + DAY).toISOString().slice(0, 10);
  exp.max = new Date(today.getTime() + 365 * DAY).toISOString().slice(0, 10);
  exp.value = defaultExpiry(today);
  for (const k of FIELDS) $(`g-${k}`).addEventListener("input", update);
  $("g-copy").addEventListener("click", () => copyText($("g-output").textContent, $("g-copy")));
  $("g-download").addEventListener("click", download);
  update();
  const d = new URLSearchParams(location.search).get("d");
  if (d) runCheck(d, { push: false });
}

init();
