// Writes a security.txt from the form, and fills the form from a file that was checked.
import { valuesOf } from "./parse.js";
import { parseExpires, DAY } from "./check.js";

const EMAILISH = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/;
const LANG_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{1,8})*$/i;

function lines(s) {
  return String(s || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
}

// "security@example.com" becomes "mailto:security@example.com"; a phone number
// with a + becomes tel:. Anything else is kept as typed and checked below.
export function normaliseContact(v) {
  if (/^(mailto|tel|https?):/i.test(v)) return v;
  if (EMAILISH.test(v)) return `mailto:${v}`;
  if (/^\+[0-9][0-9 ().-]{5,}$/.test(v)) return `tel:${v.replace(/[ ().]/g, "")}`;
  return v;
}

export function defaultExpiry(now = new Date()) {
  // A day under a year, at midnight UTC, so it never counts as "more than a year".
  const d = new Date(now.getTime() + 364 * DAY);
  return d.toISOString().slice(0, 10);
}

export function build(form, now = new Date()) {
  const problems = [];
  const out = [];
  const contacts = lines(form.contacts).map(normaliseContact);
  if (!contacts.length) problems.push("Add at least one contact, such as an email address, a phone number or an https:// page.");
  for (const c of contacts) {
    if (!/^(mailto:\S+@\S+|tel:\+?[0-9-]+|https:\/\/\S+)$/i.test(c)) problems.push(`"${c}" isn't an email address, phone number or https:// address.`);
  }
  const expiresDay = String(form.expires || "").trim();
  const expires = parseExpires(`${expiresDay}T00:00:00Z`);
  if (!expires) problems.push("Pick an expiry date.");
  else if (expires <= now) problems.push("The expiry date has to be in the future.");
  else if (expires - now > 366 * DAY) problems.push("Pick an expiry date less than a year away. The standard recommends it, so the file gets looked at regularly.");

  const https = (label, values) => {
    for (const v of values) if (!/^https:\/\/\S+$/i.test(v)) problems.push(`${label}: "${v}" must be a full https:// address.`);
    return values;
  };
  const encryption = lines(form.encryption);
  for (const v of encryption) if (!/^(https:\/\/|dns:|openpgp4fpr:)\S+$/i.test(v)) problems.push(`Encryption: "${v}" should be an https://, dns: or openpgp4fpr: address.`);
  const policy = https("Policy", lines(form.policy));
  const acks = https("Acknowledgments", lines(form.acknowledgments));
  const hiring = https("Hiring", lines(form.hiring));
  const canonical = https("Canonical", lines(form.canonical));
  const langs = String(form.languages || "").split(",").map((t) => t.trim()).filter(Boolean);
  for (const t of langs) if (!LANG_TAG.test(t)) problems.push(`Preferred-Languages: "${t}" isn't a language tag. Use tags such as en, nl, fr.`);

  for (const c of contacts) out.push(`Contact: ${c}`);
  if (expires) out.push(`Expires: ${expires.toISOString().replace(".000Z", "Z")}`);
  for (const v of encryption) out.push(`Encryption: ${v}`);
  for (const v of acks) out.push(`Acknowledgments: ${v}`);
  if (langs.length) out.push(`Preferred-Languages: ${langs.join(", ")}`);
  for (const v of canonical) out.push(`Canonical: ${v}`);
  for (const v of policy) out.push(`Policy: ${v}`);
  for (const v of hiring) out.push(`Hiring: ${v}`);
  return { text: out.join("\n") + "\n", problems };
}

// Fill the form from a checked file, with a fresh expiry date.
export function fromParsed(parsed, domain, now = new Date()) {
  const join = (key) => valuesOf(parsed, key).map((f) => f.value).join("\n");
  return {
    contacts: join("contact"),
    expires: defaultExpiry(now),
    encryption: join("encryption"),
    acknowledgments: join("acknowledgments"),
    languages: valuesOf(parsed, "preferred-languages").map((f) => f.value).join(", "),
    canonical: join("canonical") || (domain ? `https://${domain}/.well-known/security.txt` : ""),
    policy: join("policy"),
    hiring: join("hiring"),
  };
}
