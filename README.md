# Ratio Tracker Live Scoreboard

Public scoreboard for [@Ratio_Tracker](https://x.com/Ratio_Tracker): the numbers X doesn't show on your feed.

The site is readable by anyone. `POST /api/ratios` is the only protected route and is meant for the 30-minute scanner.

## Run locally

```bash
npm install
cp .env.example .env   # set ADMIN_API_KEY
npm run build
npm start
```

The app listens on `PORT` (default `3000`). SQLite lives at `data/ratios.db` unless `DATABASE_PATH` is set.

On first boot the database is seeded with five ratio'd posts from Dec 18–20, 2026, plus a second live snapshot from Dec 21 so history charts have more than one point.

## API

### `GET /api/ratios`

Public. Returns every tracked post, latest metrics, computed ratios, snapshot history, and board metadata (`total_tracked`, `highest_ratio`, `last_updated`).

### `POST /api/ratios`

Requires `Authorization: Bearer $ADMIN_API_KEY` or `X-Admin-Api-Key: $ADMIN_API_KEY`.

Upserts posts and appends a snapshot when any metric changed.

```bash
curl -X POST "$HOST/api/ratios" \
  -H "Authorization: Bearer $ADMIN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "posts": [
      {
        "id": "2134313935201243432",
        "handle": "mattplatkin",
        "author_name": "Matt Platkin",
        "category": "US Politics",
        "posted_at": "2026-12-19T15:44:30.000Z",
        "url": "https://x.com/mattplatkin/status/2134313935201243432",
        "excerpt": "These are the firearms that are used disproportionally in mass shootings.",
        "context": "Quote post defending assault-weapons bans.",
        "metrics": {
          "replies": 2632,
          "likes": 184,
          "quotes": 140,
          "reposts": 20,
          "bookmarks": 95,
          "views": 175180
        }
      }
    ]
  }'
```

Categories: `US Politics`, `Tech & Business`, `Sports & Entertainment`, `Trending`.

A single post object or a raw array of posts is also accepted.
