import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createDb } from './db.js';
import { loadTokens, getGradeTier, getPublicBaseUrl, buildFeedCardMetrics, resolveStatus, STATUS_BADGES } from './tokens.js';
import { seedRoster } from './seed-roster.js';
import { ingestGradePayload, seedDryRuns, applyLiveSlate } from './seed-dryruns.js';
import { renderAccountCardSvg, renderPositionTop5Svg, svgToPng } from './og.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');

function hashIp(req) {
  const salt = process.env.IP_HASH_SALT || 'xfocus-local-dev-salt';
  const rawIp = (req.headers['x-forwarded-for']?.toString().split(',')[0] || req.socket?.remoteAddress || '127.0.0.1').trim();
  return crypto.createHash('sha256').update(`${salt}:${rawIp}`).digest('hex');
}

function requireIngestKey(allowedKeys) {
  return (req, res, next) => {
    const configured = allowedKeys.map((k) => process.env[k]).filter(Boolean);
    if (configured.length === 0 && process.env.NODE_ENV !== 'production') {
      return next();
    }
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : (req.headers['x-api-key'] || '').toString().trim();
    if (!token || !configured.includes(token)) {
      return res.status(401).json({ error: 'Unauthorized ingestion request' });
    }
    next();
  };
}

function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function createApp(options = {}) {
  const db = options.db || (await createDb({
    databaseUrl: options.databaseUrl,
    pgliteDataDir: options.pgliteDataDir,
    autoMigrate: true,
  }));

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const dailyCap = () => Number(process.env.LITE_GRADE_DAILY_CAP || 150);
  const hourlyIpLimit = () => Number(process.env.LITE_GRADE_HOURLY_IP_LIMIT || 5);

  // --- Health & Meta ---
  app.get('/api/health', async (_req, res) => {
    try {
      const [posRes, accRes, gradeRes, catRes, offRes] = await Promise.all([
        db.query('SELECT COUNT(*)::int AS count FROM position_groups'),
        db.query('SELECT COUNT(*)::int AS count FROM accounts WHERE is_active = TRUE'),
        db.query(`SELECT COUNT(*)::int AS count FROM account_grades ag JOIN accounts a ON a.id = ag.account_id
                  WHERE ag.is_qualified = TRUE AND a.is_active = TRUE
                    AND ag.id = (SELECT g.id FROM account_grades g WHERE g.account_id = a.id ORDER BY g.computed_at DESC, g.id DESC LIMIT 1)`),
        db.query(`SELECT pg.slug, COUNT(DISTINCT a.id)::int AS qualified
                  FROM position_groups pg
                  LEFT JOIN account_positions ap ON ap.position_group_id = pg.id AND ap.is_primary = TRUE
                  LEFT JOIN accounts a ON a.id = ap.account_id AND a.is_active = TRUE
                    AND EXISTS (SELECT 1 FROM account_grades ag WHERE ag.account_id = a.id AND ag.is_qualified = TRUE
                      AND ag.id = (SELECT g.id FROM account_grades g WHERE g.account_id = a.id ORDER BY g.computed_at DESC, g.id DESC LIMIT 1))
                  GROUP BY pg.slug ORDER BY pg.slug`),
        db.query(`SELECT COUNT(*)::int AS count FROM accounts WHERE roster_status = 'offseason'`),
      ]);
      const categories = Object.fromEntries(catRes.rows.map((r) => [r.slug, r.qualified]));
      res.json({
        status: 'ok',
        driver: db.driver,
        public_base_url: getPublicBaseUrl(),
        counts: {
          positions: posRes.rows[0].count,
          accounts: accRes.rows[0].count,
          qualified_grades: gradeRes.rows[0].count,
          offseason_accounts: offRes.rows[0].count,
          categories_populated: Object.values(categories).filter((n) => n > 0).length,
          qualified_by_category: categories,
        },
      });
    } catch (err) {
      res.status(500).json({ status: 'error', message: err.message });
    }
  });

  app.get('/api/v1/tokens', (_req, res) => {
    res.json(loadTokens());
  });

  // --- Public Read Endpoints ---
  app.get('/api/v1/positions', async (_req, res) => {
    const { rows } = await db.query(`
      SELECT
        pg.id, pg.slug, pg.display_name, pg.group_tier, pg.pull_day_of_week,
        pg.live_sweep_tier, pg.weekly_post_cap,
        COUNT(DISTINCT CASE WHEN a.is_active = TRUE THEN a.id END)::int AS account_count,
        COUNT(DISTINCT CASE WHEN ag.is_qualified AND a.is_active THEN ag.account_id END)::int AS graded_count,
        COUNT(DISTINCT CASE WHEN a.roster_status = 'offseason' THEN a.id END)::int AS offseason_count
      FROM position_groups pg
      LEFT JOIN account_positions ap ON ap.position_group_id = pg.id AND ap.is_primary = TRUE
      LEFT JOIN accounts a ON a.id = ap.account_id
      LEFT JOIN LATERAL (
        SELECT g.account_id, g.is_qualified FROM account_grades g WHERE g.account_id = ap.account_id ORDER BY g.computed_at DESC, g.id DESC LIMIT 1
      ) ag ON TRUE
      WHERE pg.is_active = TRUE
      GROUP BY pg.id
      ORDER BY pg.id ASC
    `);
    res.json({ positions: rows });
  });

  app.get('/api/v1/positions/overview', async (req, res) => {
    const perPosition = Math.min(Math.max(parseInt(req.query.limit || '5', 10) || 5, 1), 10);
    const { rows: pgs } = await db.query(`SELECT id, slug, display_name FROM position_groups WHERE is_active = TRUE ORDER BY id ASC`);
    const out = [];
    for (const pg of pgs) {
      const { rows } = await db.query(`
        SELECT a.x_user_id, a.username, a.display_name, a.profile_image_url_400, a.ideological_lane,
               ag.overall_grade, ag.rank_position, ag.median_views, ag.top5_subline, ag.qualifying_posts_n,
               ag.advanced_metrics_json, ag.is_qualified
        FROM accounts a
        JOIN account_positions ap ON ap.account_id = a.id AND ap.is_primary = TRUE
        JOIN LATERAL (
          SELECT * FROM account_grades g WHERE g.account_id = a.id ORDER BY g.computed_at DESC, g.id DESC LIMIT 1
        ) ag ON TRUE
        WHERE ap.position_group_id = $1 AND a.is_active = TRUE AND ag.is_qualified = TRUE
        ORDER BY ag.rank_position ASC NULLS LAST, ag.overall_grade DESC
        LIMIT $2
      `, [pg.id, perPosition]);
      const win = await db.query(`
        SELECT gp.period_type, ag.window_start, ag.window_end
        FROM account_grades ag
        JOIN accounts a ON a.id = ag.account_id
        JOIN grading_periods gp ON gp.id = ag.grading_period_id
        JOIN account_positions ap ON ap.account_id = a.id AND ap.is_primary = TRUE
        WHERE ap.position_group_id = $1 AND a.is_active = TRUE
        ORDER BY ag.computed_at DESC LIMIT 1
      `, [pg.id]);
      out.push({
        slug: pg.slug,
        display_name: pg.display_name,
        window_type: win.rows[0]?.period_type || null,
        window_start: win.rows[0]?.window_start || null,
        window_end: win.rows[0]?.window_end || null,
        top: rows.map((r) => ({ ...r, tier_badge: getGradeTier(r.overall_grade, r.is_qualified) })),
      });
    }
    res.json({ positions: out, per_position: perPosition });
  });

  app.get('/api/v1/leaderboards', async (req, res) => {
    const positionSlug = req.query.position ? String(req.query.position).trim() : null;
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : null;
    const limit = Math.min(Math.max(parseInt(req.query.limit || '50', 10) || 50, 1), 200);

    const params = [];
    const where = ['a.is_active = TRUE'];
    if (positionSlug) {
      params.push(positionSlug);
      where.push(`pg.slug = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      where.push(`(a.username_lower LIKE $${params.length} OR LOWER(a.display_name) LIKE $${params.length})`);
    }
    params.push(limit);

    const qualifiedOnly = String(req.query.include_unqualified || '') !== 'true';
    if (qualifiedOnly) where.push('COALESCE(ag.is_qualified, FALSE) = TRUE');

    const { rows } = await db.query(`
      SELECT
        a.x_user_id, a.username, a.display_name, a.verified_type, a.roster_status,
        a.profile_image_url_400, a.ideological_lane,
        pg.slug AS position_slug, pg.display_name AS position_display_name,
        snap.followers_count, snap.following_count, snap.tweet_count,
        ag.overall_grade, ag.raw_composite, ag.power_score, ag.tier,
        ag.rank_position, ag.overall_rank, ag.rank_delta, ag.grade_delta,
        ag.qualifying_posts_n, COALESCE(ag.is_qualified, FALSE) AS is_qualified,
        ag.median_views, ag.ratio_wl,
        ag.subgrades_json, ag.raw_metrics_json, ag.advanced_metrics_json,
        ag.feed_card_metrics_json, ag.top5_subline, ag.window_start, ag.window_end,
        ag.model_version
      FROM accounts a
      JOIN account_positions ap ON ap.account_id = a.id AND ap.is_primary = TRUE
      JOIN position_groups pg ON pg.id = ap.position_group_id
      LEFT JOIN LATERAL (
        SELECT followers_count, following_count, tweet_count
        FROM account_snapshots s
        WHERE s.account_id = a.id
        ORDER BY s.snapshot_at DESC
        LIMIT 1
      ) snap ON TRUE
      LEFT JOIN LATERAL (
        SELECT *
        FROM account_grades g
        WHERE g.account_id = a.id
        ORDER BY g.computed_at DESC, g.id DESC
        LIMIT 1
      ) ag ON TRUE
      WHERE ${where.join(' AND ')}
      ORDER BY
        (ag.id IS NOT NULL) DESC,
        COALESCE(ag.is_qualified, FALSE) DESC,
        ag.overall_grade DESC NULLS LAST,
        snap.followers_count DESC NULLS LAST
      LIMIT $${params.length}
    `, params);

    const formatted = rows.map((r) => {
      const status = resolveStatus(r.overall_grade === undefined && r.qualifying_posts_n === undefined ? null : r, r);
      const tierInfo = getGradeTier(r.overall_grade, r.is_qualified, status);
      return {
        ...r,
        status,
        window_type: r.advanced_metrics_json?.window_type || null,
        tier_badge: tierInfo,
        feed_card_metrics: buildFeedCardMetrics(r, r.position_slug),
      };
    });

    res.json({
      position: positionSlug || 'all',
      count: formatted.length,
      entries: formatted,
    });
  });

  app.get('/api/v1/accounts/:handle', async (req, res) => {
    const clean = String(req.params.handle).replace(/^@/, '').trim().toLowerCase();
    const { rows } = await db.query(`
      SELECT
        a.*, pg.slug AS position_slug, pg.display_name AS position_display_name,
        snap.followers_count, snap.following_count, snap.tweet_count, snap.listed_count, snap.snapshot_at
      FROM accounts a
      LEFT JOIN account_positions ap ON ap.account_id = a.id AND ap.is_primary = TRUE
      LEFT JOIN position_groups pg ON pg.id = ap.position_group_id
      LEFT JOIN LATERAL (
        SELECT followers_count, following_count, tweet_count, listed_count, snapshot_at
        FROM account_snapshots s
        WHERE s.account_id = a.id
        ORDER BY s.snapshot_at DESC
        LIMIT 1
      ) snap ON TRUE
      WHERE a.username_lower = $1
      LIMIT 1
    `, [clean]);

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Account not found on roster', handle: clean });
    }
    const account = rows[0];
    if (account.roster_status === 'offseason' || ['yankees', 'dodgers', 'mets'].includes(account.username_lower)) {
      return res.status(404).json({ error: 'Account not found on roster', handle: clean });
    }
    const gradesRes = await db.query(`
      SELECT ag.*, gp.period_type, gp.label AS period_label
      FROM account_grades ag
      JOIN grading_periods gp ON gp.id = ag.grading_period_id
      WHERE ag.account_id = $1
      ORDER BY ag.window_end DESC, ag.id DESC
      LIMIT 12
    `, [account.id]);

    const latestGrade = gradesRes.rows[0] || null;
    const profileStatus = resolveStatus(latestGrade, account);
    const tierBadge = getGradeTier(latestGrade?.overall_grade, Boolean(latestGrade?.is_qualified), profileStatus);
    const tokens = loadTokens();

    res.json({
      account,
      status: profileStatus,
      status_badge: profileStatus === 'graded' ? null : { ...STATUS_BADGES[profileStatus] },
      latest_grade: latestGrade
        ? {
            ...latestGrade,
            status: profileStatus,
            window_type: latestGrade.advanced_metrics_json?.window_type || latestGrade.period_type || null,
            tier_badge: tierBadge,
            feed_card_metrics: buildFeedCardMetrics(latestGrade, account.position_slug),
          }
        : null,
      grade_history: gradesRes.rows,
      web_labels: tokens.labels?.webProfileMetrics || {},
      og_image_url: `${getPublicBaseUrl()}/api/v1/og/u/${account.username}.png`,
    });
  });

  app.get('/api/v1/highlights', async (req, res) => {
    const type = req.query.type ? String(req.query.type) : null;
    const includeUnreviewed = req.query.include_unreviewed === 'true';
    const params = [];
    const where = [];
    if (type) {
      params.push(type);
      where.push(`event_type = $${params.length}`);
    }
    if (!includeUnreviewed) {
      where.push(`(requires_editorial_review = FALSE OR editorial_approved_at IS NOT NULL)`);
    }
    const sql = `
      SELECT * FROM ratio_events
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY detected_at DESC, id DESC
      LIMIT 50
    `;
    const { rows } = await db.query(sql, params);
    res.json({ highlights: rows });
  });

  // Legacy /api/ratios compatibility
  app.get('/api/ratios', async (_req, res) => {
    const { rows } = await db.query(`
      SELECT * FROM ratio_events
      WHERE requires_editorial_review = FALSE OR editorial_approved_at IS NOT NULL
      ORDER BY detected_at DESC, id DESC
      LIMIT 50
    `);
    res.json({ ratios: rows });
  });

  app.get('/api/ratios/:id', async (req, res) => {
    const { rows } = await db.query(`SELECT * FROM ratio_events WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  });

  // --- On-Demand /grade/:handle Lite Grade Funnel ---
  async function handleLiteGradeLookup(req, res) {
    const rawHandle = String(req.params.handle || '').replace(/^@/, '').trim();
    if (!/^[A-Za-z0-9_]{1,15}$/.test(rawHandle)) {
      return res.status(400).json({ error: 'Invalid X handle format' });
    }
    const handleLower = rawHandle.toLowerCase();
    const ipHash = hashIp(req);

    // 1. Opt-out check
    const optRes = await db.query(`SELECT 1 FROM grade_opt_outs WHERE username_lower = $1`, [handleLower]);
    if (optRes.rows.length > 0) {
      await db.query(
        `INSERT INTO lite_grade_requests (username_lower, ip_hash, status, completed_at) VALUES ($1, $2, 'opted_out', NOW())`,
        [handleLower, ipHash]
      );
      return res.status(403).json({ status: 'opted_out', handle: rawHandle, message: 'This account has opted out of XFocus on-demand grades.' });
    }

    // 2. Roster fast-path (0 X API calls)
    const rosterRes = await db.query(`
      SELECT a.*, pg.slug AS position_slug, pg.display_name AS position_display_name,
             snap.followers_count
      FROM accounts a
      LEFT JOIN account_positions ap ON ap.account_id = a.id AND ap.is_primary = TRUE
      LEFT JOIN position_groups pg ON pg.id = ap.position_group_id
      LEFT JOIN LATERAL (
        SELECT followers_count FROM account_snapshots s WHERE s.account_id = a.id ORDER BY s.snapshot_at DESC LIMIT 1
      ) snap ON TRUE
      WHERE a.username_lower = $1
      LIMIT 1
    `, [handleLower]);

    if (rosterRes.rows.length > 0) {
      const acc = rosterRes.rows[0];
      const gradeRes = await db.query(
        `SELECT * FROM account_grades WHERE account_id = $1 ORDER BY computed_at DESC, id DESC LIMIT 1`,
        [acc.id]
      );
      const latest = gradeRes.rows[0] || null;
      return res.json({
        status: 'ready',
        source: 'roster',
        handle: acc.username,
        display_name: acc.display_name,
        profile_image_url_400: acc.profile_image_url_400,
        followers_count: acc.followers_count,
        position_slug: acc.position_slug,
        position_display_name: acc.position_display_name,
        grade: latest
          ? {
              ...latest,
              tier_badge: getGradeTier(latest.overall_grade, latest.is_qualified),
              feed_card_metrics: buildFeedCardMetrics(latest, acc.position_slug),
            }
          : null,
        og_image_url: `${getPublicBaseUrl()}/api/v1/og/u/${acc.username}.png`,
      });
    }

    // 3. 24h cache fast-path (0 X API calls)
    const cacheRes = await db.query(
      `SELECT * FROM lite_grade_cache WHERE username_lower = $1 AND expires_at > NOW()`,
      [handleLower]
    );
    if (cacheRes.rows.length > 0) {
      const c = cacheRes.rows[0];
      await db.query(
        `INSERT INTO lite_grade_requests (username_lower, ip_hash, status, completed_at) VALUES ($1, $2, 'cached', NOW())`,
        [handleLower, ipHash]
      );
      return res.json({
        status: 'ready',
        source: 'cache',
        handle: c.username,
        display_name: c.display_name,
        profile_image_url_400: c.profile_image_url_400,
        followers_count: c.followers_count,
        position_slug: c.position_slug,
        grade: {
          ...c,
          tier_badge: getGradeTier(c.overall_grade, c.is_qualified),
          feed_card_metrics: buildFeedCardMetrics(c, c.position_slug || ''),
        },
        og_image_url: `${getPublicBaseUrl()}/api/v1/og/grade/${c.username}.png`,
      });
    }

    // 4. Per-IP hourly rate limit (5/hr)
    const ipRes = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM lite_grade_requests
       WHERE ip_hash = $1 AND status IN ('queued', 'processing', 'completed') AND requested_at > NOW() - INTERVAL '1 hour'`,
      [ipHash]
    );
    if (ipRes.rows[0].cnt >= hourlyIpLimit()) {
      await db.query(
        `INSERT INTO lite_grade_requests (username_lower, ip_hash, status, completed_at) VALUES ($1, $2, 'rate_limited', NOW())`,
        [handleLower, ipHash]
      );
      return res.status(429).json({
        status: 'rate_limited',
        handle: rawHandle,
        limit_per_hour: hourlyIpLimit(),
        message: 'Hourly on-demand lookup limit reached. Try again in an hour.',
      });
    }

    // 5. Global daily circuit breaker (LITE_GRADE_DAILY_CAP=150)
    const capRes = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM lite_grade_requests
       WHERE status IN ('queued', 'processing', 'completed') AND requested_at > NOW() - INTERVAL '24 hours'`
    );
    if (capRes.rows[0].cnt >= dailyCap()) {
      await db.query(
        `INSERT INTO lite_grade_requests (username_lower, ip_hash, status, completed_at) VALUES ($1, $2, 'daily_cap_hit', NOW())`,
        [handleLower, ipHash]
      );
      return res.status(503).json({
        status: 'waitlist',
        handle: rawHandle,
        daily_cap: dailyCap(),
        message: 'Daily free Lite Grade capacity reached. Drop your email below and we will notify you when fresh slots open.',
      });
    }

    // 6. Enqueue for Scout async worker (0 direct X API cost on Render)
    const reqRes = await db.query(
      `INSERT INTO lite_grade_requests (username_lower, ip_hash, status) VALUES ($1, $2, 'queued') RETURNING id, requested_at`,
      [handleLower, ipHash]
    );
    return res.status(202).json({
      status: 'queued',
      request_id: reqRes.rows[0].id,
      handle: rawHandle,
      message: `@${rawHandle} is queued for an on-demand Lite Grade. Check back shortly or leave your email for a link.`,
    });
  }

  app.get('/api/v1/grade/:handle', handleLiteGradeLookup);
  app.post('/api/v1/grade/:handle', handleLiteGradeLookup);

  app.post('/api/v1/subscribe', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const source = String(req.body?.source || 'web').slice(0, 64);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid email address required' });
    }
    await db.query(
      `INSERT INTO email_subscribers (email_lower, source) VALUES ($1, $2) ON CONFLICT (email_lower) DO NOTHING`,
      [email, source]
    );
    res.status(201).json({ status: 'subscribed', email });
  });

  app.post('/api/v1/opt-out', requireIngestKey(['ADMIN_API_KEY']), async (req, res) => {
    const handle = String(req.body?.username || req.body?.handle || '').replace(/^@/, '').trim().toLowerCase();
    if (!handle) return res.status(400).json({ error: 'username required' });
    await db.query(
      `INSERT INTO grade_opt_outs (username_lower, x_user_id, reason)
       VALUES ($1, $2, $3)
       ON CONFLICT (username_lower) DO UPDATE SET reason = EXCLUDED.reason`,
      [handle, req.body?.x_user_id || null, req.body?.reason || 'user_request']
    );
    await db.query(`DELETE FROM lite_grade_cache WHERE username_lower = $1`, [handle]);
    res.json({ status: 'opted_out', username: handle });
  });

  // --- Ingestion Endpoints (Scout & Analyst Contracts) ---
  app.post('/api/v1/ingest/accounts', requireIngestKey(['SCOUT_API_KEY', 'ADMIN_API_KEY']), async (req, res) => {
    const items = Array.isArray(req.body?.accounts) ? req.body.accounts : [];
    let processed = 0;
    for (const acc of items) {
      if (!acc.x_user_id || !acc.username) continue;
      const accRes = await db.query(
        `INSERT INTO accounts (
           x_user_id, username, username_lower, display_name, verified_type,
           profile_image_url, profile_image_url_400, ideological_lane,
           pull_day_of_week, live_sweep_tier, is_active
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (x_user_id) DO UPDATE SET
           username = EXCLUDED.username,
           username_lower = EXCLUDED.username_lower,
           display_name = EXCLUDED.display_name,
           verified_type = EXCLUDED.verified_type,
           profile_image_url = EXCLUDED.profile_image_url,
           profile_image_url_400 = EXCLUDED.profile_image_url_400,
           ideological_lane = COALESCE(EXCLUDED.ideological_lane, accounts.ideological_lane),
           updated_at = NOW()
         RETURNING id`,
        [
          String(acc.x_user_id),
          acc.username,
          acc.username.toLowerCase(),
          acc.display_name || acc.username,
          acc.verified_type || 'none',
          acc.profile_image_url || null,
          acc.profile_image_url_400 || null,
          acc.ideological_lane || null,
          acc.pull_day_of_week ?? 0,
          acc.live_sweep_tier || 'tier_2',
          acc.is_active !== false,
        ]
      );
      const accountId = accRes.rows[0].id;
      if (acc.position_slug) {
        const pgRes = await db.query(`SELECT id FROM position_groups WHERE slug = $1`, [acc.position_slug]);
        if (pgRes.rows.length > 0) {
          await db.query(
            `INSERT INTO account_positions (account_id, position_group_id, is_primary)
             VALUES ($1, $2, TRUE) ON CONFLICT (account_id, position_group_id) DO NOTHING`,
            [accountId, pgRes.rows[0].id]
          );
        }
      }
      if (acc.followers_count !== undefined) {
        await db.query(
          `INSERT INTO account_snapshots (account_id, followers_count, following_count, tweet_count, listed_count, snapshot_at)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (account_id, snapshot_at) DO UPDATE SET
             followers_count = EXCLUDED.followers_count,
             following_count = EXCLUDED.following_count,
             tweet_count = EXCLUDED.tweet_count,
             listed_count = EXCLUDED.listed_count`,
          [accountId, acc.followers_count || 0, acc.following_count || 0, acc.tweet_count || 0, acc.listed_count || 0, acc.snapshot_at || new Date().toISOString()]
        );
      }
      processed++;
    }
    res.json({ status: 'ok', processed });
  });

  app.post('/api/v1/ingest/posts', requireIngestKey(['SCOUT_API_KEY', 'ADMIN_API_KEY']), async (req, res) => {
    const items = Array.isArray(req.body?.posts) ? req.body.posts : [];
    let processed = 0;
    for (const p of items) {
      if (!p.x_post_id || !p.x_user_id || p.is_retweet) continue;
      const accRes = await db.query(`SELECT id FROM accounts WHERE x_user_id = $1`, [String(p.x_user_id)]);
      if (accRes.rows.length === 0) continue;
      const postRes = await db.query(
        `INSERT INTO posts (x_post_id, account_id, text_preview, post_url, post_type, in_reply_to_post_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (x_post_id) DO UPDATE SET
           text_preview = COALESCE(EXCLUDED.text_preview, posts.text_preview)
         RETURNING id`,
        [
          String(p.x_post_id),
          accRes.rows[0].id,
          (p.text_preview || p.text || '').slice(0, 500),
          p.post_url || `https://x.com/i/web/status/${p.x_post_id}`,
          p.post_type || 'original',
          p.in_reply_to_post_id || null,
          p.created_at || new Date().toISOString(),
        ]
      );
      await db.query(
        `INSERT INTO post_snapshots (post_id, impression_count, like_count, reply_count, retweet_count, quote_count, bookmark_count, snapshot_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (post_id, snapshot_at) DO UPDATE SET
           impression_count = EXCLUDED.impression_count,
           like_count = EXCLUDED.like_count,
           reply_count = EXCLUDED.reply_count,
           retweet_count = EXCLUDED.retweet_count,
           quote_count = EXCLUDED.quote_count,
           bookmark_count = EXCLUDED.bookmark_count`,
        [
          postRes.rows[0].id,
          p.impression_count || 0,
          p.like_count || 0,
          p.reply_count || 0,
          p.retweet_count || 0,
          p.quote_count || 0,
          p.bookmark_count || 0,
          p.snapshot_at || new Date().toISOString(),
        ]
      );
      processed++;
    }
    res.json({ status: 'ok', processed });
  });

  app.post('/api/v1/ingest/highlights', requireIngestKey(['SCOUT_API_KEY', 'ADMIN_API_KEY']), async (req, res) => {
    const items = Array.isArray(req.body?.highlights) ? req.body.highlights : [req.body];
    let processed = 0;
    let flaggedForReview = 0;
    for (const h of items) {
      if (!h?.target_post_id || !h?.event_type) continue;
      const repFol = h.replier_followers != null ? Number(h.replier_followers) : null;
      const parFol = h.parent_followers != null ? Number(h.parent_followers) : null;
      const followerRatio = repFol !== null && parFol && parFol > 0 ? Number((repFol / parFol).toFixed(2)) : (h.follower_ratio ?? null);
      const megaFlag = Boolean(h.mega_replier_flag) || (followerRatio !== null && followerRatio > 10.0);
      const needsReview = Boolean(h.requires_editorial_review) || megaFlag;
      if (needsReview) flaggedForReview++;

      const extKey = h.external_key || `${h.event_type}:${h.target_post_id}:${h.dunk_reply_post_id || 'classic'}`;
      await db.query(
        `INSERT INTO ratio_events (
           external_key, event_type, target_post_id, dunk_reply_post_id,
           target_username, target_display_name, dunk_username, dunk_display_name,
           target_post_url, dunk_post_url, target_text_preview, dunk_text_preview,
           ratio_multiplier, target_likes, target_replies, target_views, dunk_likes, dunk_views,
           replier_followers, parent_followers, follower_ratio, mega_replier_flag, requires_editorial_review,
           detected_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
         ON CONFLICT (external_key) DO UPDATE SET
           ratio_multiplier = EXCLUDED.ratio_multiplier,
           target_likes = EXCLUDED.target_likes,
           target_replies = EXCLUDED.target_replies,
           dunk_likes = EXCLUDED.dunk_likes,
           dunk_views = EXCLUDED.dunk_views,
           mega_replier_flag = EXCLUDED.mega_replier_flag,
           requires_editorial_review = EXCLUDED.requires_editorial_review,
           updated_at = NOW()`,
        [
          extKey,
          h.event_type,
          String(h.target_post_id),
          h.dunk_reply_post_id ? String(h.dunk_reply_post_id) : null,
          h.target_username || 'unknown',
          h.target_display_name || null,
          h.dunk_username || null,
          h.dunk_display_name || null,
          h.target_post_url || `https://x.com/i/web/status/${h.target_post_id}`,
          h.dunk_post_url || (h.dunk_reply_post_id ? `https://x.com/i/web/status/${h.dunk_reply_post_id}` : null),
          h.target_text_preview || null,
          h.dunk_text_preview || null,
          h.ratio_multiplier ?? 1.0,
          h.target_likes || 0,
          h.target_replies || 0,
          h.target_views || 0,
          h.dunk_likes || 0,
          h.dunk_views || 0,
          repFol,
          parFol,
          followerRatio,
          megaFlag,
          needsReview,
          h.detected_at || new Date().toISOString(),
        ]
      );
      processed++;
    }
    res.json({ status: 'ok', processed, flagged_for_review: flaggedForReview });
  });

  app.post('/api/v1/ingest/grades', requireIngestKey(['ANALYST_API_KEY', 'ADMIN_API_KEY']), async (req, res) => {
    try {
      const result = await ingestGradePayload(db, req.body);
      res.json({ status: 'ok', ...result });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Async Lite Grade Worker Bridge (Scout pulls queued handles, pushes graded cache rows)
  const handleLiteGradeQueue = async (_req, res) => {
    const { rows } = await db.query(
      `SELECT id, username_lower, requested_at FROM lite_grade_requests WHERE status = 'queued' ORDER BY requested_at ASC LIMIT 25`
    );
    res.json({ queued: rows });
  };
  app.get('/api/v1/internal/lite-grade-queue', requireIngestKey(['SCOUT_API_KEY', 'ADMIN_API_KEY']), handleLiteGradeQueue);
  app.get('/api/v1/ingest/lite-grade-queue', requireIngestKey(['SCOUT_API_KEY', 'ADMIN_API_KEY']), handleLiteGradeQueue);
  // original handler replaced below:
  if (false) app.get('/api/v1/ingest/lite-grade-queue', requireIngestKey(['SCOUT_API_KEY', 'ADMIN_API_KEY']), async (_req, res) => {
    const { rows } = await db.query(
      `SELECT id, username_lower, requested_at FROM lite_grade_requests WHERE status = 'queued' ORDER BY requested_at ASC LIMIT 25`
    );
    res.json({ queued: rows });
  });

  app.post('/api/v1/ingest/lite-grades', requireIngestKey(['SCOUT_API_KEY', 'ANALYST_API_KEY', 'ADMIN_API_KEY']), async (req, res) => {
    const items = Array.isArray(req.body?.grades) ? req.body.grades : [req.body];
    let processed = 0;
    for (const g of items) {
      if (!g?.username) continue;
      const uLower = g.username.replace(/^@/, '').toLowerCase();
      await db.query(
        `INSERT INTO lite_grade_cache (
           username_lower, x_user_id, username, display_name, profile_image_url_400,
           followers_count, position_slug, overall_grade, tier, qualifying_posts_n,
           is_qualified, median_views, ratio_wl, feed_card_metrics_json, subgrades_json,
           raw_metrics_json, computed_at, expires_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16::jsonb, NOW(), NOW() + INTERVAL '24 hours')
         ON CONFLICT (username_lower) DO UPDATE SET
           overall_grade = EXCLUDED.overall_grade,
           tier = EXCLUDED.tier,
           qualifying_posts_n = EXCLUDED.qualifying_posts_n,
           is_qualified = EXCLUDED.is_qualified,
           median_views = EXCLUDED.median_views,
           ratio_wl = EXCLUDED.ratio_wl,
           feed_card_metrics_json = EXCLUDED.feed_card_metrics_json,
           subgrades_json = EXCLUDED.subgrades_json,
           raw_metrics_json = EXCLUDED.raw_metrics_json,
           computed_at = NOW(),
           expires_at = NOW() + INTERVAL '24 hours'`,
        [
          uLower,
          g.x_user_id || null,
          g.username.replace(/^@/, ''),
          g.display_name || g.username,
          g.profile_image_url_400 || null,
          g.followers_count || 0,
          g.position_slug || null,
          g.overall_grade ?? null,
          g.tier || 'Not Enough Posts',
          g.qualifying_posts_n || 0,
          Boolean(g.is_qualified),
          g.median_views || 0,
          g.ratio_wl || '0-0',
          JSON.stringify(g.feed_card_metrics || []),
          JSON.stringify(g.subgrades_json || {}),
          JSON.stringify(g.raw_metrics_json || {}),
        ]
      );
      await db.query(
        `UPDATE lite_grade_requests SET status = 'completed', completed_at = NOW()
         WHERE username_lower = $1 AND status IN ('queued', 'processing')`,
        [uLower]
      );
      processed++;
    }
    res.json({ status: 'ok', processed });
  });

  // --- Dynamic 1200x675 PNG OG Card Endpoints ---
  app.get('/api/v1/og/u/:handle.png', async (req, res) => {
    const clean = String(req.params.handle).replace(/^@/, '').trim().toLowerCase();
    const accRes = await db.query(`
      SELECT a.*, pg.slug AS position_slug, pg.display_name AS position_display_name, snap.followers_count
      FROM accounts a
      LEFT JOIN account_positions ap ON ap.account_id = a.id AND ap.is_primary = TRUE
      LEFT JOIN position_groups pg ON pg.id = ap.position_group_id
      LEFT JOIN LATERAL (
        SELECT followers_count FROM account_snapshots s WHERE s.account_id = a.id ORDER BY s.snapshot_at DESC LIMIT 1
      ) snap ON TRUE
      WHERE a.username_lower = $1
      LIMIT 1
    `, [clean]);

    if (accRes.rows.length === 0) return res.status(404).send('Account not found');
    const account = accRes.rows[0];
    if (account.roster_status === 'offseason' || ['yankees', 'dodgers', 'mets'].includes(account.username_lower)) {
      return res.status(404).send('Account not found');
    }
    const gradeRes = await db.query(
      `SELECT * FROM account_grades WHERE account_id = $1 ORDER BY computed_at DESC, id DESC LIMIT 1`,
      [account.id]
    );
    const svg = renderAccountCardSvg(account, gradeRes.rows[0] || null, { isLite: false });
    const png = svgToPng(svg);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(png);
  });

  app.get('/api/v1/og/grade/:handle.png', async (req, res) => {
    const clean = String(req.params.handle).replace(/^@/, '').trim().toLowerCase();
    const cacheRes = await db.query(`SELECT * FROM lite_grade_cache WHERE username_lower = $1`, [clean]);
    if (cacheRes.rows.length > 0) {
      const c = cacheRes.rows[0];
      const svg = renderAccountCardSvg(c, c, { isLite: true });
      const png = svgToPng(svg);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.send(png);
    }
    // Fallback to roster card if account is on the 195-account roster
    const accRes = await db.query(`
      SELECT a.*, pg.slug AS position_slug, pg.display_name AS position_display_name, snap.followers_count
      FROM accounts a
      LEFT JOIN account_positions ap ON ap.account_id = a.id AND ap.is_primary = TRUE
      LEFT JOIN position_groups pg ON pg.id = ap.position_group_id
      LEFT JOIN LATERAL (
        SELECT followers_count FROM account_snapshots s WHERE s.account_id = a.id ORDER BY s.snapshot_at DESC LIMIT 1
      ) snap ON TRUE
      WHERE a.username_lower = $1
      LIMIT 1
    `, [clean]);
    if (accRes.rows.length > 0) {
      const account = accRes.rows[0];
      const gradeRes = await db.query(
        `SELECT * FROM account_grades WHERE account_id = $1 ORDER BY computed_at DESC, id DESC LIMIT 1`,
        [account.id]
      );
      const svg = renderAccountCardSvg(account, gradeRes.rows[0] || null, { isLite: true });
      const png = svgToPng(svg);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=300');
      return res.send(png);
    }
    const svg = renderAccountCardSvg({ username: clean, display_name: `@${clean}` }, null, { isLite: true });
    const png = svgToPng(svg);
    res.setHeader('Content-Type', 'image/png');
    res.send(png);
  });

  app.get('/api/v1/og/positions/:slug.png', async (req, res) => {
    const slug = String(req.params.slug).trim().toLowerCase();
    const pgRes = await db.query(`SELECT * FROM position_groups WHERE slug = $1`, [slug]);
    if (pgRes.rows.length === 0) return res.status(404).send('Position group not found');
    const pg = pgRes.rows[0];
    const rowsRes = await db.query(`
      SELECT a.username, a.display_name, ag.overall_grade, ag.is_qualified, ag.median_views, ag.top5_subline
      FROM accounts a
      JOIN account_positions ap ON ap.account_id = a.id AND ap.is_primary = TRUE
      LEFT JOIN LATERAL (
        SELECT * FROM account_grades g WHERE g.account_id = a.id ORDER BY g.computed_at DESC, g.id DESC LIMIT 1
      ) ag ON TRUE
      WHERE ap.position_group_id = $1 AND a.is_active = TRUE AND COALESCE(ag.is_qualified, FALSE) = TRUE
      ORDER BY ag.overall_grade DESC NULLS LAST
      LIMIT 5
    `, [pg.id]);
    const svg = renderPositionTop5Svg(pg, rowsRes.rows);
    const png = svgToPng(svg);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(png);
  });

  // --- Static Frontend + Dynamic OG Meta Injection ---
  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR, { index: false }));
  }

  app.get('/account/:handle', (req, res) => {
    res.redirect(301, `/u/${encodeURIComponent(req.params.handle)}`);
  });

  app.get(/.*/, async (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    const indexPath = path.join(DIST_DIR, 'index.html');
    if (!fs.existsSync(indexPath)) {
      return res.status(200).send('XFocus API running. Run `npm run build` to build the client UI.');
    }

    let title = 'XFocus — Pro-Grade Analytics for X';
    let desc = '0–100 grades, position leaderboards, and verified ratios for X. 65 = position avg.';
    let ogImage = `${getPublicBaseUrl()}/api/v1/og/positions/sports-teams.png`;

    const uMatch = req.path.match(/^\/u\/([A-Za-z0-9_]+)$/);
    const gMatch = req.path.match(/^\/grade\/([A-Za-z0-9_]+)$/);
    const pMatch = req.path.match(/^\/positions\/([a-z0-9-]+)$/);

    if (uMatch) {
      const h = uMatch[1];
      title = `@${h} XFocus Grade & Profile — XFocus`;
      ogImage = `${getPublicBaseUrl()}/api/v1/og/u/${encodeURIComponent(h)}.png`;
    } else if (gMatch) {
      const h = gMatch[1];
      title = `@${h} Lite Grade — XFocus`;
      ogImage = `${getPublicBaseUrl()}/api/v1/og/grade/${encodeURIComponent(h)}.png`;
    } else if (pMatch) {
      const slug = pMatch[1];
      const pgRes = await db.query(`SELECT display_name FROM position_groups WHERE slug = $1 LIMIT 1`, [slug]);
      const displayName = pgRes.rows[0]?.display_name
        || slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      title = `${displayName} Power Rankings — XFocus`;
      ogImage = `${getPublicBaseUrl()}/api/v1/og/positions/${encodeURIComponent(slug)}.png`;
    }

    let html = fs.readFileSync(indexPath, 'utf8');
    const metaBlock = `
    <title>${escapeHtmlAttr(title)}</title>
    <meta name="description" content="${escapeHtmlAttr(desc)}" />
    <meta property="og:title" content="${escapeHtmlAttr(title)}" />
    <meta property="og:description" content="${escapeHtmlAttr(desc)}" />
    <meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtmlAttr(title)}" />
    <meta name="twitter:description" content="${escapeHtmlAttr(desc)}" />
    <meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />`;
    html = html.replace('<!--XFOCUS_META-->', metaBlock);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  });

  return { app, db };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const { app, db } = await createApp();
  if (process.env.XFOCUS_AUTO_SEED !== 'false') {
    const { rows } = await db.query('SELECT COUNT(*)::int AS count FROM position_groups');
    if ((rows[0]?.count || 0) === 0) {
      const rosterRes = await seedRoster(db);
      console.log(`[xfocus-web] auto-seeded positions=${rosterRes.positions} accounts=${rosterRes.accounts}`);
    }
    // Idempotent live-data sync on every boot: roster/profile refresh + slate status + all live grade files.
    const slate = await applyLiveSlate(db);
    const dryRes = await seedDryRuns(db);
    console.log(`[xfocus-web] grade sync slate=${JSON.stringify(slate)} payloads=${dryRes.length} upserted=${dryRes.reduce((n, r) => n + r.upserted, 0)}`);
  }
  app.listen(port, () => {
    console.log(`[xfocus-web] listening on http://localhost:${port}`);
  });
}
