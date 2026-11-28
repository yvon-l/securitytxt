// Builds the results on the page. Everything that came from the checked site
// goes in as text, never as HTML, so a hostile file can't inject anything.
import { STATUS_LABEL } from "./check.js";

export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    n.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return n;
}

export async function copyText(text, button) {
  try { await navigator.clipboard.writeText(text); flash(button, "Copied"); }
  catch { flash(button, "Couldn't copy"); }
}

function flash(button, word) {
  if (!button) return;
  const was = button.dataset.label || button.textContent;
  button.dataset.label = was;
  button.textContent = word;
  setTimeout(() => { button.textContent = was; }, 1600);
}

const CHIP_CLASS = { good: "s-good", work: "s-work", broken: "s-broken", risk: "s-risk", info: "s-info", missing: "s-missing" };
const TONE = { good: "good", work: "work", risk: "risk", missing: "work", unreachable: "work" };

function chip(status, tidy) {
  if (status === "work" && tidy) return el("span", { class: "chip s-info", text: "Tidy" });
  return el("span", { class: `chip ${CHIP_CLASS[status] || "s-info"}`, text: STATUS_LABEL[status] || status });
}

function verdictCard(result) {
  const order = ["broken", "risk", "missing", "work"];
  const top = order.map((s) => result.findings.find((f) => f.status === s && !f.tidy)).find(Boolean)
    || result.findings.find((f) => f.status === "work") || null;
  return el("section", { class: `verdict v-${TONE[result.verdict]}`, "aria-labelledby": "verdict-h" },
    el("p", { class: "verdict-domain mono", text: result.domain }),
    el("h2", { id: "verdict-h", class: "verdict-label", text: result.label }),
    el("p", { class: "verdict-line", text: result.line }),
    top && result.verdict !== "missing" && result.verdict !== "unreachable" ? el("div", { class: "first-fix" },
      el("p", { class: "first-fix-h", text: top.tidy ? "Worth tidying" : "Fix this first" }),
      el("p", { class: "first-fix-title", text: top.title }),
      el("p", { class: "first-fix-detail", text: top.detail }),
    ) : null,
  );
}

function findingsSection(result) {
  const rank = { broken: 0, risk: 1, missing: 2, work: 3, good: 4, info: 5 };
  const list = [...result.findings].sort((a, b) => rank[a.status] - rank[b.status]);
  return el("section", { class: "block", "aria-labelledby": "find-h" },
    el("h2", { id: "find-h", class: "block-h", text: "What the file says" }),
    el("ul", { class: "findings" }, list.map((f) => el("li", { class: `finding f-${f.status}` },
      chip(f.status, f.tidy),
      el("div", {},
        el("p", { class: "finding-title", text: f.line ? `${f.title} (line ${f.line})` : f.title }),
        el("p", { class: "finding-detail", text: f.detail }),
      ),
    ))),
  );
}

function rawSection(result) {
  if (!result.file) return null;
  return el("section", { class: "block", "aria-labelledby": "raw-h" },
    el("h2", { id: "raw-h", class: "block-h", text: "The file" }),
    el("p", { class: "block-lede", text: `As served at ${result.file.url}${result.file.contentType ? `, as ${result.file.contentType}` : ""}.` }),
    el("pre", { class: "file mono", text: result.file.text }),
  );
}

export function renderResult(container, result, { onEdit } = {}) {
  container.replaceChildren();
  const link = `${location.origin}${location.pathname}?d=${encodeURIComponent(result.domain)}`;
  const copyLink = el("button", { type: "button", class: "btn", text: "Copy link to this check" });
  copyLink.addEventListener("click", () => copyText(link, copyLink));
  // What the button does depends on the result: nothing to fix on a good file.
  const label = !result.file ? "Write one now" : result.verdict === "good" ? "Edit or renew it" : "Fix it in the generator";
  const edit = el("button", { type: "button", class: ["good", "unreachable"].includes(result.verdict) ? "btn" : "btn btn-solid", text: label });
  edit.addEventListener("click", () => onEdit && onEdit(result));
  container.append(
    verdictCard(result),
    result.file ? findingsSection(result) : el("section", { class: "block" }, el("ul", { class: "findings" }, result.findings.map((f) => el("li", { class: "finding" }, chip(f.status), el("div", {}, el("p", { class: "finding-title", text: f.title }), el("p", { class: "finding-detail", text: f.detail })))))),
    rawSection(result) || "",
    el("div", { class: "actions" }, edit, copyLink),
  );
}

export function renderError(container, domain, words) {
  container.replaceChildren(el("section", { class: "verdict v-work" },
    el("p", { class: "verdict-domain mono", text: domain }),
    el("h2", { class: "verdict-label", text: "Couldn't check this domain" }),
    el("p", { class: "verdict-line", text: words }),
  ));
}
