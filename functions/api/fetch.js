// GET /api/fetch?domain=example.com
// Returns what /.well-known/security.txt and /security.txt on that domain
// answered, as JSON, for the page to check. Only same-origin requests from the
// page are expected; nothing is stored or logged.
import { fetchSecurityTxt } from "../_lib/fetch-file.js";

const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "no-referrer",
};

export function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

export async function handle(request, deps = {}) {
  if (request.method !== "GET") return json(405, { ok: false, error: "method" });
  const url = new URL(request.url);
  const domain = url.searchParams.get("domain") || "";
  if (domain.length > 253) return json(400, { ok: false, error: "bad-domain" });
  // Refuse a request another site's page made, so this can't be used from elsewhere.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return json(403, { ok: false, error: "forbidden" });
  const result = await fetchSecurityTxt(domain.toLowerCase(), deps);
  return json(result.ok ? 200 : 400, result);
}

export async function onRequest(context) {
  try {
    return await handle(context.request);
  } catch {
    return json(500, { ok: false, error: "internal" });
  }
}
