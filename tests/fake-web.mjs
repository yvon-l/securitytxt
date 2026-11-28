// A fake internet for the tests: each URL maps to the answer a site would give.
const TEXT = "text/plain; charset=utf-8";
const future = (days) => new Date(Date.now() + days * 86400000).toISOString().replace(/\.\d+Z$/, "Z");

export const GOOD = [
  "# Our security contact",
  "Contact: mailto:security@good.example.com",
  "Contact: https://good.example.com/report",
  `Expires: ${future(200)}`,
  "Preferred-Languages: en, nl",
  "Canonical: https://good.example.com/.well-known/security.txt",
  "Policy: https://good.example.com/policy",
  "",
].join("\n");

export const SITES = {
  "https://good.example.com/.well-known/security.txt": { status: 200, type: TEXT, body: GOOD },
  "https://good.example.com/security.txt": { status: 301, location: "/.well-known/security.txt" },
  "https://none.example.com/.well-known/security.txt": { status: 404, type: "text/html", body: "<h1>Not found</h1>" },
  "https://none.example.com/security.txt": { status: 404, type: "text/html", body: "<h1>Not found</h1>" },
  "https://spa.example.com/.well-known/security.txt": { status: 200, type: "text/html", body: "<!doctype html><title>Home</title>" },
  "https://spa.example.com/security.txt": { status: 200, type: "text/html", body: "<!doctype html><title>Home</title>" },
  "https://old.example.com/.well-known/security.txt": { status: 200, type: TEXT, body: "Contact: mailto:a@old.example.com\nExpires: 2020-01-01T00:00:00Z\n" },
  "https://old.example.com/security.txt": { status: 404 },
  "https://bad.example.com/.well-known/security.txt": { status: 200, type: "text/plain", body: "Contact: security@bad.example.com\nThis line is wrong\n" },
  "https://bad.example.com/security.txt": { status: 404 },
  "https://evil.example.com/.well-known/security.txt": { status: 200, type: TEXT, body: `Contact: mailto:x@evil.example.com\nExpires: ${future(100)}\nPolicy: https://evil.example.com/<img src=x onerror="window.__pwned=1">\n<script>window.__pwned=1</script>\n` },
  "https://evil.example.com/security.txt": { status: 404 },
  "https://moved.example.com/.well-known/security.txt": { status: 302, location: "https://other.example.net/.well-known/security.txt" },
  "https://moved.example.com/security.txt": { status: 404 },
  "https://other.example.net/.well-known/security.txt": { status: 200, type: TEXT, body: `Contact: mailto:s@other.example.net\nExpires: ${future(100)}\n` },
  "https://private.example.com/.well-known/security.txt": { status: 302, location: "https://127.0.0.1/secret" },
  "https://private.example.com/security.txt": { status: 302, location: "http://intranet.local/" },
};

// A fetch() for the function that answers from SITES and records what was asked.
export function fakeFetch(asked = []) {
  return async (url, init = {}) => {
    asked.push({ url, init });
    const s = SITES[url];
    if (!s) throw new TypeError("network");
    const headers = new Headers();
    if (s.type) headers.set("content-type", s.type);
    if (s.location) headers.set("location", s.location);
    return new Response(s.body ?? "", { status: s.status, headers });
  };
}
