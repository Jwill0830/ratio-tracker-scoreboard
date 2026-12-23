import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const resolveDataFile = (name, fallback) => {
  const bundled = path.join(__dirname, '..', 'data', name);
  return fs.existsSync(bundled) ? bundled : fallback;
};
const DEFAULT_DRYRUN_PATHS = [
  resolveDataFile('dry-run-sports-teams-v2.json', '/workspace/xfocus/analytics/dry-run-sports-teams-v2.json'),
  resolveDataFile('dry-run-tech-founders-v2.json', '/workspace/xfocus/analytics/dry-run-tech-founders-v2.json'),
];

export async function ingestGradePayload(db, payload) {
  const posRes = await db.query(`SELECT id FROM position_groups WHERE slug = $1`, [payload.position_group]);
  if (posRes.rows.length === 0) {
    throw new Error(`Unknown position_group: ${payload.position_group}`);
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
  ];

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
        r.median_views ?? 0,
        r.ratio_wl || '0-0',
        JSON.stringify(r.subgrades_json || {}),
        JSON.stringify(r.raw_metrics_json || {}),
        JSON.stringify(r.advanced_metrics_json || {}),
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

  return { position_group: payload.position_group, grading_period_id: gradingPeriodId, upserted };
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await createDb({ autoMigrate: true });
  const results = await seedDryRuns(db);
  console.log('[seed:dryruns]', JSON.stringify(results));
  await db.close();
}
