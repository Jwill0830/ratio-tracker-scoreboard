import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from './index.js';
import { seedRoster } from './seed-roster.js';
import { seedDryRuns, applyLiveSlate } from './seed-dryruns.js';
import { renderAccountCardSvg, sanitizeDisplayName } from './og.js';

let server;
let baseUrl;
let db;

before(async () => {
  process.env.LITE_GRADE_DAILY_CAP = '6';
  process.env.LITE_GRADE_HOURLY_IP_LIMIT = '5';
  const built = await createApp({ pgliteDataDir: 'memory://' });
  db = built.db;
  await seedRoster(db);
  await applyLiveSlate(db);
  await seedDryRuns(db);

  await new Promise((resolve) => {
    server = built.app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await db.close();
});

describe('XFocus Phase 2 Platform End-to-End', () => {
  it('excludes offseason sports teams and never shows fake 0 median views', async () => {
    for (const handle of ['Yankees', 'Dodgers', 'Mets']) {
      const res = await fetch(`${baseUrl}/api/v1/accounts/${handle}`);
      assert.equal(res.status, 404, `${handle} should be removed from tracking`);
    }

    const search = await (await fetch(`${baseUrl}/api/v1/leaderboards?search=yankees&include_unqualified=true`)).json();
    assert.equal(search.entries.length, 0);

    const pc = await (await fetch(`${baseUrl}/api/v1/accounts/patrickc`)).json();
    assert.equal(pc.status, 'not_enough_posts');
    assert.equal(pc.latest_grade.tier_badge.label, 'NOT ENOUGH POSTS');
    assert.equal(pc.latest_grade.feed_card_metrics[0].value, '98.2K');

    const aoc = await (await fetch(`${baseUrl}/api/v1/accounts/AOC`)).json();
    assert.equal(aoc.status, 'not_on_slate');

    const ov = await (await fetch(`${baseUrl}/api/v1/positions/overview?limit=5`)).json();
    assert.equal(ov.positions.length, 13);
    for (const p of ov.positions) assert.equal(p.top.length, 5, `${p.slug} top5`);
  });

  it('verifies all 15 Postgres tables and live slate seed (130 active + 0 offseason)', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.counts.positions, 13);
    assert.equal(body.counts.accounts, 130); // in-season slate only
    assert.equal(body.counts.offseason_accounts, 0);
    assert.equal(body.counts.qualified_grades, 121);
    assert.equal(body.counts.categories_populated, 13);
    for (const [slug, n] of Object.entries(body.counts.qualified_by_category)) {
      assert.ok(n >= 5, `${slug} has only ${n} qualified`);
    }
  });

  it('returns 13 dynamic positions and live Sports Teams + Tech Founders leaderboards', async () => {
    const posRes = await fetch(`${baseUrl}/api/v1/positions`);
    const posBody = await posRes.json();
    assert.equal(posBody.positions.length, 13);

    const stRes = await fetch(`${baseUrl}/api/v1/leaderboards?position=sports-teams`);
    const stBody = await stRes.json();
    assert.equal(stBody.entries[0].username, '49ers');
    assert.equal(Number(stBody.entries[0].overall_grade), 76.5);
    assert.ok(!stBody.entries.some((e) => ['Yankees', 'Dodgers', 'Mets'].includes(e.username)), 'offseason MLB hidden from board');
    const sportsPos = posBody.positions.find((p) => p.slug === 'sports-teams');
    assert.equal(sportsPos.account_count, 10);
    assert.equal(sportsPos.offseason_count, 0);
    const inSeason = ['Chiefs', 'Eagles', 'dallascowboys', '49ers', 'RamsNFL', 'Giants', 'BuffaloBills', 'Lakers', 'celtics', 'nyknicks'];
    const stAll = await (await fetch(`${baseUrl}/api/v1/leaderboards?position=sports-teams&include_unqualified=true&limit=50`)).json();
    assert.deepEqual(stAll.entries.map((e) => e.username).sort(), [...inSeason].sort());

    const tfRes = await fetch(`${baseUrl}/api/v1/leaderboards?position=tech-founders`);
    const tfBody = await tfRes.json();
    assert.equal(tfBody.entries[0].username, 'tobi');
    assert.equal(Number(tfBody.entries[0].overall_grade), 74.8);
  });

  it('returns full account profile with Audience Approval label and 0-0 Engagement Rate fallback', async () => {
    const res = await fetch(`${baseUrl}/api/v1/accounts/Chiefs`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.account.username, 'Chiefs');
    assert.equal(body.web_labels.arc, 'Audience Approval');
    assert.equal(body.web_labels.ee, 'Engagement Rate');
    assert.equal(body.latest_grade.feed_card_metrics[2].label, 'Engagement Rate');
    assert.equal(body.latest_grade.feed_card_metrics[2].value, '2.2%');
    assert.ok(!String(body.latest_grade.feed_card_metrics[2].value).includes('eng/view'));
  });

  it('strips BMP and astral emoji from OG display names and keeps long names clear of the grade box', () => {
    assert.equal(sanitizeDisplayName('Speed⭐️'), 'Speed');
    assert.equal(sanitizeDisplayName('Sir Doge of the Coin ⚔️'), 'Sir Doge of the Coin');
    assert.equal(sanitizeDisplayName('Marc Andreessen 🇺🇸'), 'Marc Andreessen');
    assert.equal(sanitizeDisplayName('Spark ✨ ⚡ ☀️'), 'Spark');

    const dogeSvg = renderAccountCardSvg(
      { username: 'dogeofficialceo', display_name: 'Sir Doge of the Coin ⚔️', followers_count: 1698366, position_display_name: 'Reply Guys', position_slug: 'reply-guys' },
      { is_qualified: true, overall_grade: 46.5, qualifying_posts_n: 50, rank_position: 9, ratio_wl: '0-0', median_views: 9551, subgrades_json: { rfp: 22.6 }, raw_metrics_json: { oid: 0.026 } },
    );
    assert.match(dogeSvg, /Sir Doge of the Coin/);
    assert.doesNotMatch(dogeSvg, /⚔|⭐|🇺🇸/);
    const nameMatch = dogeSvg.match(/<text x="56" y="205"[^>]*font-size="(\d+)"[^>]*>([^<]*)<\/text>/);
    assert.ok(nameMatch, 'display name text node');
    const nameSize = Number(nameMatch[1]);
    const nameText = nameMatch[2];
    assert.ok(56 + nameText.length * nameSize * 0.62 <= 834 - 28, `display name overflows grade box: ${nameText} @ ${nameSize}px`);

    const pmarcaSvg = renderAccountCardSvg(
      { username: 'pmarca', display_name: 'Marc Andreessen 🇺🇸', followers_count: 6649491, roster_status: 'reserve', position_display_name: 'Tech Founders' },
      null,
    );
    assert.match(pmarcaSvg, /NOT ON CURRENT SLATE/);
    assert.match(pmarcaSvg, /Not in this week(?:'|&#39;)s graded Top 10/);
    assert.doesNotMatch(pmarcaSvg, /🇺🇸/);
  });

  it('renders valid 1200x675 PNG OG cards for /u/:handle, /grade/:handle, and /positions/:slug', async () => {
    for (const ep of [
      '/api/v1/og/u/Chiefs.png',
      '/api/v1/og/grade/Chiefs.png',
      '/api/v1/og/positions/sports-teams.png',
      '/api/v1/og/u/dogeofficialceo.png',
      '/api/v1/og/u/ishowspeedsui.png',
      '/api/v1/og/u/pmarca.png',
    ]) {
      const res = await fetch(`${baseUrl}${ep}`);
      assert.equal(res.status, 200, `Expected 200 for ${ep}`);
      assert.equal(res.headers.get('content-type'), 'image/png');
      const buf = Buffer.from(await res.arrayBuffer());
      // PNG magic bytes: 89 50 4E 47
      assert.equal(buf[0], 0x89);
      assert.equal(buf[1], 0x50);
      assert.equal(buf[2], 0x4e);
      assert.equal(buf[3], 0x47);
      assert.ok(buf.length > 5000, `Expected non-trivial PNG for ${ep}`);
    }
  });

  it('handles /grade/:handle roster fast-path, async Scout queue bridge, cache, rate-limit, daily cap, and opt-out', async () => {
    // 1. Roster fast-path
    const r1 = await fetch(`${baseUrl}/api/v1/grade/Chiefs`);
    assert.equal(r1.status, 200);
    assert.equal((await r1.json()).source, 'roster');

    // 2. Off-roster enqueue
    const r2 = await fetch(`${baseUrl}/api/v1/grade/offroster1`, { headers: { 'x-forwarded-for': '10.0.0.1' } });
    assert.equal(r2.status, 202);
    assert.equal((await r2.json()).status, 'queued');

    // 3. Scout pulls queue & posts lite grade
    const qRes = await fetch(`${baseUrl}/api/v1/internal/lite-grade-queue`);
    const qBody = await qRes.json();
    assert.ok(qBody.queued.some((q) => q.username_lower === 'offroster1'));

    const postRes = await fetch(`${baseUrl}/api/v1/ingest/lite-grades`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grades: [{
          username: 'offroster1',
          display_name: 'Off Roster One',
          followers_count: 15000,
          overall_grade: 72.4,
          tier: 'Starter',
          qualifying_posts_n: 9,
          is_qualified: true,
          median_views: 12000,
          ratio_wl: '0-0',
        }],
      }),
    });
    assert.equal(postRes.status, 200);

    // 4. Subsequent lookup hits 24h cache
    const r3 = await fetch(`${baseUrl}/api/v1/grade/offroster1`);
    assert.equal(r3.status, 200);
    const b3 = await r3.json();
    assert.equal(b3.source, 'cache');
    assert.equal(Number(b3.grade.overall_grade), 72.4);

    // 5. Hourly IP rate limit (5/hr)
    for (let i = 2; i <= 5; i++) {
      const r = await fetch(`${baseUrl}/api/v1/grade/offroster${i}`, { headers: { 'x-forwarded-for': '10.0.0.1' } });
      assert.equal(r.status, 202);
    }
    const rLimit = await fetch(`${baseUrl}/api/v1/grade/offroster6`, { headers: { 'x-forwarded-for': '10.0.0.1' } });
    assert.equal(rLimit.status, 429);

    // 6. Global daily cap (cap=6; 5 used by 10.0.0.1 -> 1 more succeeds, next hits waitlist)
    const rCapOk = await fetch(`${baseUrl}/api/v1/grade/otherip1`, { headers: { 'x-forwarded-for': '10.0.0.2' } });
    assert.equal(rCapOk.status, 202);
    const rCapHit = await fetch(`${baseUrl}/api/v1/grade/otherip2`, { headers: { 'x-forwarded-for': '10.0.0.2' } });
    assert.equal(rCapHit.status, 503);
    assert.equal((await rCapHit.json()).status, 'waitlist');

    // 7. Opt-out blocks future lookups
    const optRes = await fetch(`${baseUrl}/api/v1/opt-out`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'offroster1' }),
    });
    assert.equal(optRes.status, 200);
    const blocked = await fetch(`${baseUrl}/api/v1/grade/offroster1`);
    assert.equal(blocked.status, 403);
  });

  it('enforces mega_replier_flag editorial guardrail on /api/v1/ingest/highlights & /api/ratios', async () => {
    const res = await fetch(`${baseUrl}/api/v1/ingest/highlights`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        highlights: [
          {
            event_type: 'reply_dunk',
            target_post_id: '9001',
            dunk_reply_post_id: '9002',
            target_username: 'smallacct',
            dunk_username: 'megaacct',
            ratio_multiplier: 4.2,
            target_likes: 500,
            dunk_likes: 2100,
            replier_followers: 5000000,
            parent_followers: 10000, // 500x > 10x -> auto-flagged!
          },
          {
            event_type: 'classic_ratio',
            target_post_id: '9003',
            target_username: 'badtakeacct',
            ratio_multiplier: 3.1,
            target_likes: 400,
            target_replies: 1240,
          },
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.processed, 2);
    assert.equal(body.flagged_for_review, 1);

    const pub = await (await fetch(`${baseUrl}/api/v1/highlights`)).json();
    assert.equal(pub.highlights.length, 1);
    assert.equal(pub.highlights[0].target_post_id, '9003');
  });

  it('injects dynamic OG meta tags on /u/:handle and redirects /account/:handle -> /u/:handle', async () => {
    const htmlRes = await fetch(`${baseUrl}/u/Chiefs`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('property="og:image"'));
    assert.ok(html.includes('/api/v1/og/u/Chiefs.png'));

    const redir = await fetch(`${baseUrl}/account/Chiefs`, { redirect: 'manual' });
    assert.equal(redir.status, 301);
    assert.equal(redir.headers.get('location'), '/u/Chiefs');

    const methodRes = await fetch(`${baseUrl}/methodology`);
    assert.equal(methodRes.status, 200);
    const methodHtml = await methodRes.text();
    assert.ok(methodHtml.includes('id="root"'));
  });
});
