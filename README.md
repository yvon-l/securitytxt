# securitytxt

Check a domain's security.txt against the standard, in plain words, or write one in a couple of minutes.

**Use it:** https://securitytxt.kimberly-wood.com

A security.txt file ([RFC 9116](https://www.rfc-editor.org/rfc/rfc9116)) tells people who find a security problem on your site how to report it. Most sites don't have one, and many that do have one that's quietly expired. I wanted a checker that says what's wrong in plain words and hands you a fixed file, without a signup.

## What it checks

- **Where it lives.** `/.well-known/security.txt`, or only the old `/security.txt`, or a second copy that disagrees. A site that answers every address with its home page is not counted as having a file.
- **How it's served.** Over https, as `text/plain; charset=utf-8`, valid UTF-8, a sensible size. Redirects are shown, and a redirect to another domain is pointed out, because a researcher can't tell a move from a takeover.
- **The required fields.** At least one Contact (`mailto:`, `tel:` or `https://`), and exactly one Expires, in the right format, in the future and less than a year away.
- **Everything else.** Canonical has to list the address the file was found at. Policy, Acknowledgments, Hiring, CSAF and Encryption have to be links, and https where they're web pages. Preferred-Languages has to be language tags. Lines that aren't fields, fields the standard doesn't define, and signed files are all noted.

The result is a verdict in plain words: **Set up correctly**, **Works, with gaps**, **Out of date**, **Not valid yet** or **No security.txt yet**. No letter grade.

## The generator

Fill in a contact and an expiry date (and anything else you have), and it writes the file, checked by the same rules, with Copy and Download. After a check, **Fix it in the generator** fills the form from that site's file with a fresh expiry date. The generator runs entirely in your browser.

## How it works

A browser can't read another site's files, so one small Cloudflare Pages Function (`functions/api/fetch.js`) fetches them. It can only ever fetch `/.well-known/security.txt` and `/security.txt`, over https, on a public domain name, so it can't be used as a general proxy:

- names that only exist on private networks (`localhost`, `.local`, `.internal`, `.home.arpa` and the like), IP addresses, ports and user names are refused before anything is fetched;
- redirects are followed by hand, at most three, and each one is checked the same way;
- at most 32 KB is read, with an 8 second time limit;
- errors come back as fixed words, never a message from the network;
- requests from other sites' pages are refused.

Everything else, the parsing and every finding, happens in your browser, from the rules in `site/src/`. There's no AI involved: the same file always gets the same answer.

## What it sends where

The domain you check goes to this site's function on Cloudflare, which fetches the file from that domain and sends it back. The function doesn't store or log the domains. No cookies, no analytics. The page's Content Security Policy only allows connections to this site.

## Run it locally

```
npm install
npm run serve
```

Then open http://127.0.0.1:8788. The local server runs the same function, so checks fetch real sites. There's no build step: `site/` is the whole site and `functions/` the one function.

## Tests

```
npm test
```

Unit tests run the parser, every check and the generator against known files, and the function against a fake web: what it refuses, redirects, size and time limits. Browser tests load the real page in Chromium under the real Content Security Policy and check the verdicts, the generator, the copy and download buttons, and that a hostile file is shown as text and never runs. They also run on every push.

The site has its own security.txt, and a test fails a month before it expires.

## License

MIT. The fonts (Bricolage Grotesque, Instrument Sans, JetBrains Mono) are under the SIL Open Font License; their licenses are in `site/fonts/`.
