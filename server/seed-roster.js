import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_ROSTER_PATH = path.join(__dirname, '..', 'data', 'starter-roster-v1.json');
const DEFAULT_ROSTER_PATH = process.env.XFOCUS_ROSTER_PATH || (fs.existsSync(BUNDLED_ROSTER_PATH) ? BUNDLED_ROSTER_PATH : '/workspace/xfocus/data/starter-roster-v1.json');

const METRIC_DEFINITIONS = [
  ['ee', 'Engagement Efficiency', 'Efficiency', 'Weighted engagements divided by impressions, log-transformed and position-normalized.', 'v1.2-locked', 0.25, 0.20],
  ['rfp', 'Reach-to-Follower Punch', 'Reach Punch', 'Log-ratio of median views to follower count, measuring outperformance vs. account size.', 'v1.2-locked', 0.20, 0.15],
  ['arc', 'Audience Resonance & Consensus', 'Audience Approval', 'Positive engagement share vs. reply pushback across mature posts.', 'v1.2-locked', 0.20, 0.15],
  ['rwl', 'Ratio Win/Loss Record', 'Ratio Record', 'Classic ratio defenses and reply-ratio victories minus ratio losses.', 'v1.2-locked', 0.15, 0.10],
  ['con', 'Consistency Index', 'Consistency', 'Interquartile stability of post engagement so one-hit wonders do not dominate.', 'v1.2-locked', 0.10, 0.10],
  ['oid', 'Outlier Impact / Dunk Rate', 'Breakout Rate', 'Rate of 3x-median breakout posts (or Reply Ratio Dunks for Reply Guys).', 'v1.2-locked', 0.10, 0.30],
];

export async function seedRoster(db, rosterPath = DEFAULT_ROSTER_PATH) {
  const data = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));

  const posIdBySlug = new Map();
  for (const pg of data.position_groups) {
    const res = await db.query(
      `INSERT INTO position_groups (slug, display_name, group_tier, pull_day_of_week, live_sweep_tier, weekly_post_cap)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (slug) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         group_tier = EXCLUDED.group_tier,
         pull_day_of_week = EXCLUDED.pull_day_of_week,
         live_sweep_tier = EXCLUDED.live_sweep_tier,
         weekly_post_cap = EXCLUDED.weekly_post_cap,
         updated_at = NOW()
       RETURNING id, slug`,
      [pg.slug, pg.display_name, pg.group_tier || 'launch', pg.pull_day_of_week ?? 0, pg.live_sweep_tier || 'tier_2', pg.weekly_post_cap || 50]
    );
    posIdBySlug.set(res.rows[0].slug, res.rows[0].id);
  }

  let accountCount = 0;
  for (const acc of data.accounts) {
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
         ideological_lane = EXCLUDED.ideological_lane,
         pull_day_of_week = EXCLUDED.pull_day_of_week,
         live_sweep_tier = EXCLUDED.live_sweep_tier,
         is_active = EXCLUDED.is_active,
         updated_at = NOW()
       RETURNING id`,
      [
        String(acc.x_user_id),
        acc.username,
        acc.username.toLowerCase(),
        acc.display_name,
        acc.verified_type || 'none',
        acc.profile_image_url,
        acc.profile_image_url_400,
        acc.ideological_lane || null,
        acc.pull_day_of_week ?? 0,
        acc.live_sweep_tier || 'tier_2',
        acc.is_active !== false,
      ]
    );
    const accountId = accRes.rows[0].id;
    const positionGroupId = posIdBySlug.get(acc.position_slug);

    if (positionGroupId) {
      await db.query(
        `INSERT INTO account_positions (account_id, position_group_id, is_primary)
         VALUES ($1, $2, TRUE)
         ON CONFLICT (account_id, position_group_id) DO UPDATE SET is_primary = TRUE`,
        [accountId, positionGroupId]
      );
    }

    await db.query(
      `INSERT INTO account_snapshots (account_id, followers_count, following_count, tweet_count, listed_count, snapshot_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (account_id, snapshot_at) DO UPDATE SET
         followers_count = EXCLUDED.followers_count,
         following_count = EXCLUDED.following_count,
         tweet_count = EXCLUDED.tweet_count,
         listed_count = EXCLUDED.listed_count`,
      [accountId, acc.followers_count || 0, acc.following_count || 0, acc.tweet_count || 0, acc.listed_count || 0, acc.snapshot_at]
    );
    accountCount++;
  }

  for (const m of METRIC_DEFINITIONS) {
    await db.query(
      `INSERT INTO metric_definitions (code, display_name, web_label, description, model_version, weight_standard, weight_reply_guys)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (code) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         web_label = EXCLUDED.web_label,
         description = EXCLUDED.description,
         model_version = EXCLUDED.model_version,
         weight_standard = EXCLUDED.weight_standard,
         weight_reply_guys = EXCLUDED.weight_reply_guys,
         updated_at = NOW()`,
      m
    );
  }

  // Seed verified Round 1/2 highlight example (with mega_replier_flag guardrail demonstrated)
  await db.query(
    `INSERT INTO ratio_events (
       external_key, event_type, target_post_id, dunk_reply_post_id,
       target_username, target_display_name, dunk_username, dunk_display_name,
       target_post_url, dunk_post_url, target_text_preview, dunk_text_preview,
       ratio_multiplier, target_likes, target_replies, target_views, dunk_likes, dunk_views,
       replier_followers, parent_followers, follower_ratio, mega_replier_flag, requires_editorial_review,
       detected_at
     )
     VALUES (
       'verified-elon-sawyer-2026-12-20', 'reply_dunk', '2002400000000000001', '2002400000000000002',
       'SawyerMerritt', 'Sawyer Merritt', 'elonmusk', 'Elon Musk',
       'https://x.com/SawyerMerritt', 'https://x.com/elonmusk',
       'Verified Dec 20 reply ratio benchmark (held for editorial review under >10x mega-replier guardrail).',
       'Mega-account reply with 3.5x parent likes — flagged requires_editorial_review=true.',
       3.54, 3445, 280, 310000, 12199, 965800,
       215000000, 950000, 226.32, TRUE, TRUE,
       '2026-12-20T21:00:00Z'
     )
     ON CONFLICT (external_key) DO NOTHING`
  );

  await db.query(
    `INSERT INTO ingestion_runs (source, run_type, status, records_processed, api_calls_used, meta_json, finished_at)
     VALUES ('seed-roster', 'roster_sync', 'completed', $1, 0, $2::jsonb, NOW())`,
    [accountCount, JSON.stringify({ roster_path: rosterPath, positions: posIdBySlug.size })]
  );

  return { positions: posIdBySlug.size, accounts: accountCount };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await createDb({ autoMigrate: true });
  const result = await seedRoster(db);
  console.log(`[seed:roster] seeded positions=${result.positions} accounts=${result.accounts}`);
  await db.close();
}
