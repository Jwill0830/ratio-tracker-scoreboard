import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const resolveDataFile = (name, fallback) => {
  const bundled = path.join(__dirname, '..', 'data', name);
  return fs.existsSync(bundled) ? bundled : fallback;
};
const LIVE_MANIFEST = 'live-manifest-v1.json';
const LEGACY_DRYRUN_PATHS = [
  resolveDataFile('dry-run-sports-teams-v2.json', '/workspace/xfocus/analytics/dry-run-sports-teams-v2.json'),
  resolveDataFile('dry-run-tech-founders-v2.json', '/workspace/xfocus/analytics/dry-run-tech-founders-v2.json'),
];
const DATA_DIR = path.join(__dirname, '..', 'data');
const OFFSEASON_HANDLES = ['yankees', 'dodgers', 'mets'];
const OFFSEASON_X_USER_IDS = ['40927173', '23043294', '39367703'];

function isOffseasonRow(row) {
  if (!row) return false;
  const status = String(row.status || '').toLowerCase();
  const tier = String(row.tier || '').toLowerCase();
  const handle = String(row.username || '').toLowerCase();
  const id = String(row.x_user_id || '');
  return status === 'offseason' || tier === 'offseason' || OFFSEASON_HANDLES.includes(handle) || OFFSEASON_X_USER_IDS.includes(id);
}

export function liveManifestPath() {
  const p = path.join(DATA_DIR, LIVE_MANIFEST);
  return fs.existsSync(p) ? p : null;
}

function liveGradePaths() {
  const mp = liveManifestPath();
  if (!mp) return null;
  const manifest = JSON.parse(fs.readFileSync(mp, 'utf8'));
  return (manifest.grade_files || []).map((f) => path.join(DATA_DIR, f)).filter((f) => fs.existsSync(f));
}

const DEFAULT_DRYRUN_PATHS = liveGradePaths() || LEGACY_DRYRUN_PATHS;

export async function ingestGradePayload(db, payload) {
  const positionSlug = payload.position_group || payload.position_slug;
  const posRes = await db.query(`SELECT id FROM position_groups WHERE slug = $1`, [positionSlug]);
  if (posRes.rows.length === 0) {
    throw new Error(`Unknown position_group: ${positionSlug}`);
  }
  const positionGroupId = posRes.rows[0].id;

  const periodType = payload.window_type || 'weekly';
  const label = payload.period_label || `${payload.window_start.slice(0, 10)} to ${payload.window_end.slice(0, 10)}`;
  const gpRes = await db.query(
    `INSERT INTO grading_periods (period_type, label, window_start, window_end, is_current)
     VALUES ($1, $2, $3, $4, TRUE)
     ON CONFLICT (period_type, window_start, window_end) DO UPDATE SET
       label = EXCLUDED.label,
       is_current = TRUE
     RETURNING id`,
    [periodType, label, payload.window_start, payload.window_end]
  );
  const gradingPeriodId = gpRes.rows[0].id;
  const modelVersion = payload.model_version || 'v1.2-locked';

  const allRows = [
    ...(payload.rankings || []).map((r) => ({ ...r, _qualified: true })),
    ...(payload.unqualified || payload.not_enough_posts || []).map((r) => ({ ...r, _qualified: false })),
  ].filter((r) => !isOffseasonRow(r));

  let upserted = 0;
  for (const r of allRows) {
    const accRes = await db.query(`SELECT id FROM accounts WHERE x_user_id = $1`, [String(r.x_user_id)]);
    if (accRes.rows.length === 0) continue;
    const accountId = accRes.rows[0].id;
    const isQualified = r.is_qualified !== undefined ? Boolean(r.is_qualified) : r._qualified;

    await db.query(
      `INSERT INTO account_grades (
         account_id, position_group_id, grading_period_id, model_version,
         window_start, window_end, overall_grade, raw_composite, power_score,
         tier, rank_position, rank_delta, grade_delta, qualifying_posts_n,
         is_qualified, median_views, ratio_wl,
         subgrades_json, raw_metrics_json, advanced_metrics_json,
         feed_card_metrics_json, top5_subline, computed_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
         $18::jsonb, $19::jsonb, $20::jsonb, $21::jsonb, $22, $23
       )
       ON CONFLICT (account_id, grading_period_id, model_version) DO UPDATE SET
         position_group_id = EXCLUDED.position_group_id,
         overall_grade = EXCLUDED.overall_grade,
         raw_composite = EXCLUDED.raw_composite,
         power_score = EXCLUDED.power_score,
         tier = EXCLUDED.tier,
         rank_position = EXCLUDED.rank_position,
         rank_delta = EXCLUDED.rank_delta,
         grade_delta = EXCLUDED.grade_delta,
         qualifying_posts_n = EXCLUDED.qualifying_posts_n,
         is_qualified = EXCLUDED.is_qualified,
         median_views = EXCLUDED.median_views,
         ratio_wl = EXCLUDED.ratio_wl,
         subgrades_json = EXCLUDED.subgrades_json,
         raw_metrics_json = EXCLUDED.raw_metrics_json,
         advanced_metrics_json = EXCLUDED.advanced_metrics_json,
         feed_card_metrics_json = EXCLUDED.feed_card_metrics_json,
         top5_subline = EXCLUDED.top5_subline,
         computed_at = EXCLUDED.computed_at`,
      [
        accountId,
        positionGroupId,
        gradingPeriodId,
        modelVersion,
        payload.window_start,
        payload.window_end,
        isQualified ? (r.overall_grade ?? null) : null,
        isQualified ? (r.raw_composite ?? null) : null,
        isQualified ? (r.power_score ?? r.overall_grade ?? null) : null,
        isQualified ? (r.tier || 'Average') : 'Not Enough Posts',
        isQualified ? (r.rank_position ?? r.rank ?? null) : null,
        r.rank_delta ?? null,
        r.grade_delta ?? null,
        r.qualifying_posts_n ?? 0,
        isQualified,
        r.median_views ?? null,
        r.ratio_wl || '0-0',
        JSON.stringify(r.subgrades_json || {}),
        JSON.stringify(r.raw_metrics_json || {}),
        JSON.stringify({
          ...(r.advanced_metrics_json || {}),
          ...(r.status ? { status: r.status } : {}),
          window_type: r.window_type || payload.window_type || 'weekly',
        }),
        JSON.stringify(r.feed_card_metrics || []),
        r.top5_subline || null,
        payload.computed_at || new Date().toISOString(),
      ]
    );
    upserted++;
  }

  // Recompute overall_rank across all qualified accounts for this grading period
  await db.query(
    `WITH ranked AS (
       SELECT id, ROW_NUMBER() OVER (ORDER BY power_score DESC NULLS LAST, overall_grade DESC NULLS LAST, id ASC) AS rn
       FROM account_grades
       WHERE grading_period_id = $1 AND is_qualified = TRUE
     )
     UPDATE account_grades ag
     SET overall_rank = ranked.rn
     FROM ranked
     WHERE ag.id = ranked.id`,
    [gradingPeriodId]
  );

  return { position_group: positionSlug, grading_period_id: gradingPeriodId, upserted };
}

export async function seedDryRuns(db, paths = DEFAULT_DRYRUN_PATHS) {
  const results = [];
  for (const p of paths) {
    if (!fs.existsSync(p)) continue;
    const payload = JSON.parse(fs.readFileSync(p, 'utf8'));
    results.push(await ingestGradePayload(db, payload));
  }
  return results;
}

/**
 * Apply the live graded slate idempotently:
 *  - upsert live profile data (display name, avatar, followers) for every in-season pulled account
 *  - set roster_status = active | reserve (offseason sports teams are not tracked)
 *  - hide reserve accounts (is_active = FALSE) so stale/never-pulled rows never show on leaderboards
 *  - delete previously seeded offseason accounts and their grades
 *  - remove stale grade rows for slate accounts that are not part of the live dataset
 */
export async function applyLiveSlate(db) {
  const mp = liveManifestPath();
  if (!mp) return null;
  const manifest = JSON.parse(fs.readFileSync(mp, 'utf8'));
  const snapshotAt = manifest.snapshot_at || new Date().toISOString();

  for (const acc of manifest.accounts || []) {
    if (isOffseasonRow(acc)) continue;
    const accRes = await db.query(
      `INSERT INTO accounts (
         x_user_id, username, username_lower, display_name, verified_type,
         profile_image_url, profile_image_url_400, ideological_lane, is_active, roster_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, 'active')
       ON CONFLICT (x_user_id) DO UPDATE SET
         username = EXCLUDED.username,
         username_lower = EXCLUDED.username_lower,
         display_name = EXCLUDED.display_name,
         verified_type = EXCLUDED.verified_type,
         profile_image_url = COALESCE(EXCLUDED.profile_image_url, accounts.profile_image_url),
         profile_image_url_400 = COALESCE(EXCLUDED.profile_image_url_400, accounts.profile_image_url_400),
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
      ]
    );
    const accountId = accRes.rows[0].id;
    if (acc.position_slug) {
      const pgRes = await db.query(`SELECT id FROM position_groups WHERE slug = $1`, [acc.position_slug]);
      if (pgRes.rows.length > 0) {
        await db.query(
          `INSERT INTO account_positions (account_id, position_group_id, is_primary)
           VALUES ($1, $2, TRUE)
           ON CONFLICT (account_id, position_group_id) DO UPDATE SET is_primary = TRUE`,
          [accountId, pgRes.rows[0].id]
        );
      }
    }
    if (acc.followers_count !== undefined && acc.followers_count !== null) {
      await db.query(
        `INSERT INTO account_snapshots (account_id, followers_count, following_count, tweet_count, listed_count, snapshot_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (account_id, snapshot_at) DO UPDATE SET
           followers_count = EXCLUDED.followers_count,
           following_count = EXCLUDED.following_count,
           tweet_count = EXCLUDED.tweet_count,
           listed_count = EXCLUDED.listed_count`,
        [accountId, acc.followers_count || 0, acc.following_count || 0, acc.tweet_count || 0, acc.listed_count || 0, snapshotAt]
      );
    }
  }

  const activeIds = (manifest.active_x_user_ids || []).map(String);
  await db.query(
    `UPDATE accounts SET
       roster_status = CASE
         WHEN x_user_id = ANY($1::text[]) THEN 'active'
         ELSE 'reserve' END,
       is_active = (x_user_id = ANY($1::text[])),
       updated_at = NOW()`,
    [activeIds]
  );

  // Drop previously seeded offseason MLB teams (and any leftover roster_status=offseason rows)
  // so production DBs hide them from health counts, search, menus, and profiles.
  const removed = await db.query(
    `DELETE FROM accounts
     WHERE roster_status = 'offseason'
        OR username_lower = ANY($1::text[])
        OR x_user_id = ANY($2::text[])
     RETURNING id`,
    [OFFSEASON_HANDLES, OFFSEASON_X_USER_IDS]
  );
  const offseasonRemoved = removed.rowCount || 0;

  // Drop stale (pre-live) grades for accounts that remain visible, unless they belong to the live dataset.
  const liveComputedAt = manifest.computed_at || null;
  let staleRemoved = 0;
  if (liveComputedAt) {
    const del = await db.query(
      `DELETE FROM account_grades ag
       USING accounts a
       WHERE ag.account_id = a.id
         AND a.roster_status = 'active'
         AND ag.computed_at < $1::timestamptz`,
      [liveComputedAt]
    );
    staleRemoved = del.rowCount || 0;
  }
  return { active: activeIds.length, offseason: 0, offseason_removed: offseasonRemoved, stale_removed: staleRemoved };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await createDb({ autoMigrate: true });
  const slate = await applyLiveSlate(db);
  const results = await seedDryRuns(db);
  console.log('[seed:dryruns]', JSON.stringify({ slate, results }));
  await db.close();
}
