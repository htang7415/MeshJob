# Contributing

Use Node.js 22.13 or newer and the checked-in lockfile.

```sh
npm ci
npm test
npm run build
```

Load `dist/` as an unpacked extension for local development. Follow the project’s [agent guide](AGENTS.md) and [development guide](docs/development.md).

- Use fake profile data and anonymize fixtures from real pages or email. Add a regression case for each real-world bug.
- Stop autofill at review. Never submit a real application.
- Respect robots.txt and site rate limits. Stop on HTTP 429, HTTP 403 or CAPTCHA. Never bypass rate limits or bot protection.
