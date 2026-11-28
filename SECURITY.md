# Security

securitytxt is a static page plus one Cloudflare Pages Function. It has no account, no database, no analytics and no cookies.

## Reporting a problem

Please don't open a public issue for a security or privacy problem. Use GitHub's private reporting instead:

https://github.com/yvon-l/securitytxt/security/advisories/new

Include what you did, what happened, and your browser if it matters.

## What counts

- Any way to make the function fetch something other than `/.well-known/security.txt` or `/security.txt` on a public https host, including through redirects
- Anything from a checked site shown as HTML or run as code, instead of plain text
- The function storing or logging the domains people check, or sending them anywhere else
- A verdict that says a file is valid when the standard says it isn't

## Supported versions

Only what's live at securitytxt.kimberly-wood.com. Fixes land on `main` and deploy from there.
