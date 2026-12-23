# XFocus Web Platform (Phase 2, v1.0)

Standalone XFocus analytics site for X: 0–100 position grades, 13 leaderboards, 130-account in-season slate, shareable OG cards, and on-demand Lite Grades.

Public URL: [https://xfocushq.com](https://xfocushq.com)

## Local run

```bash
npm install
cp .env.example .env
npm run build
npm start
```

The server listens on `0.0.0.0:$PORT` (default `3000`). Without `DATABASE_URL`, it uses local PGlite Postgres in `.pglite-data/` and auto-seeds the roster plus Sports Teams / Tech Founders dry-run grades.

## Tests

```bash
npm install
npm run build
npm test
```

`npm test` runs end-to-end checks covering the 15-table schema, 130-account in-season slate, leaderboards, OG PNGs, Lite Grade flow, editorial guardrails, and dynamic OG meta tags.

## Render Option B

`render.yaml` defines the Option B Blueprint:

- Web service `xfocus-web` on the free plan, bound for `xfocushq.com` and `www.xfocushq.com`
- Managed Postgres `xfocus-db` (`0.1c-256mb`)
- `PUBLIC_BASE_URL=https://xfocushq.com`
- Secrets: `ADMIN_API_KEY`, `SCOUT_API_KEY`, `ANALYST_API_KEY`

Do not commit `node_modules/`, `dist/`, `.pglite-data/`, or `.env`.
