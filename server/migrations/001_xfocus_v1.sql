-- XFocus Web Platform — PostgreSQL Schema v1 (001_xfocus_v1.sql)
-- 15 tables supporting 13+ dynamic position groups, immutable x_user_id identity,
-- staggered weekly/rolling grading windows, JSONB advanced metrics,
-- false-positive dunk guardrails, and rate-limited /grade/<handle> Lite Grades.

CREATE TABLE IF NOT EXISTS position_groups (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  group_tier TEXT NOT NULL DEFAULT 'launch',
  pull_day_of_week SMALLINT NOT NULL DEFAULT 0 CHECK (pull_day_of_week BETWEEN 0 AND 6),
  live_sweep_tier TEXT NOT NULL DEFAULT 'tier_2',
  weekly_post_cap INTEGER NOT NULL DEFAULT 50,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS accounts (
  id BIGSERIAL PRIMARY KEY,
  x_user_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  verified_type TEXT DEFAULT 'none',
  profile_image_url TEXT,
  profile_image_url_400 TEXT,
  ideological_lane TEXT,
  pull_day_of_week SMALLINT NOT NULL DEFAULT 0 CHECK (pull_day_of_week BETWEEN 0 AND 6),
  live_sweep_tier TEXT NOT NULL DEFAULT 'tier_2',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS account_positions (
  id BIGSERIAL PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  position_group_id BIGINT NOT NULL REFERENCES position_groups(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, position_group_id)
);

CREATE TABLE IF NOT EXISTS account_snapshots (
  id BIGSERIAL PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  followers_count INTEGER NOT NULL DEFAULT 0,
  following_count INTEGER NOT NULL DEFAULT 0,
  tweet_count INTEGER NOT NULL DEFAULT 0,
  listed_count INTEGER NOT NULL DEFAULT 0,
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, snapshot_at)
);
CREATE INDEX IF NOT EXISTS idx_account_snapshots_latest ON account_snapshots (account_id, snapshot_at DESC);

CREATE TABLE IF NOT EXISTS posts (
  id BIGSERIAL PRIMARY KEY,
  x_post_id TEXT NOT NULL UNIQUE,
  account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  text_preview TEXT,
  post_url TEXT NOT NULL,
  post_type TEXT NOT NULL DEFAULT 'original' CHECK (post_type IN ('original', 'reply', 'quote')),
  in_reply_to_post_id TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_posts_account_created ON posts (account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS post_snapshots (
  id BIGSERIAL PRIMARY KEY,
  post_id BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  impression_count INTEGER NOT NULL DEFAULT 0,
  like_count INTEGER NOT NULL DEFAULT 0,
  reply_count INTEGER NOT NULL DEFAULT 0,
  retweet_count INTEGER NOT NULL DEFAULT 0,
  quote_count INTEGER NOT NULL DEFAULT 0,
  bookmark_count INTEGER NOT NULL DEFAULT 0,
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (post_id, snapshot_at)
);
CREATE INDEX IF NOT EXISTS idx_post_snapshots_latest ON post_snapshots (post_id, snapshot_at DESC);

CREATE TABLE IF NOT EXISTS ratio_events (
  id BIGSERIAL PRIMARY KEY,
  external_key TEXT UNIQUE,
  event_type TEXT NOT NULL CHECK (event_type IN ('classic_ratio', 'reply_dunk')),
  target_post_id TEXT NOT NULL,
  dunk_reply_post_id TEXT,
  target_username TEXT NOT NULL,
  target_display_name TEXT,
  dunk_username TEXT,
  dunk_display_name TEXT,
  target_post_url TEXT NOT NULL,
  dunk_post_url TEXT,
  target_text_preview TEXT,
  dunk_text_preview TEXT,
  ratio_multiplier NUMERIC(8,2) NOT NULL DEFAULT 1.00,
  target_likes INTEGER NOT NULL DEFAULT 0,
  target_replies INTEGER NOT NULL DEFAULT 0,
  target_views INTEGER NOT NULL DEFAULT 0,
  dunk_likes INTEGER NOT NULL DEFAULT 0,
  dunk_views INTEGER NOT NULL DEFAULT 0,
  replier_followers INTEGER,
  parent_followers INTEGER,
  follower_ratio NUMERIC(10,2),
  mega_replier_flag BOOLEAN NOT NULL DEFAULT FALSE,
  requires_editorial_review BOOLEAN NOT NULL DEFAULT FALSE,
  editorial_approved_at TIMESTAMPTZ,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ratio_events_public ON ratio_events (event_type, requires_editorial_review, detected_at DESC);

CREATE TABLE IF NOT EXISTS grading_periods (
  id BIGSERIAL PRIMARY KEY,
  period_type TEXT NOT NULL CHECK (period_type IN ('weekly', 'rolling_30d', 'season')),
  label TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  window_end TIMESTAMPTZ NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (period_type, window_start, window_end)
);

CREATE TABLE IF NOT EXISTS metric_definitions (
  code TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  web_label TEXT NOT NULL,
  description TEXT NOT NULL,
  model_version TEXT NOT NULL DEFAULT 'v1.2-locked',
  weight_standard NUMERIC(5,3) NOT NULL DEFAULT 0,
  weight_reply_guys NUMERIC(5,3) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS account_grades (
  id BIGSERIAL PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  position_group_id BIGINT NOT NULL REFERENCES position_groups(id) ON DELETE CASCADE,
  grading_period_id BIGINT NOT NULL REFERENCES grading_periods(id) ON DELETE CASCADE,
  model_version TEXT NOT NULL DEFAULT 'v1.2-locked',
  window_start TIMESTAMPTZ NOT NULL,
  window_end TIMESTAMPTZ NOT NULL,
  overall_grade NUMERIC(4,1),
  raw_composite NUMERIC(4,1),
  power_score NUMERIC(4,1),
  tier TEXT NOT NULL DEFAULT 'Not Enough Posts',
  rank_position INTEGER,
  overall_rank INTEGER,
  rank_delta INTEGER,
  grade_delta NUMERIC(4,1),
  qualifying_posts_n INTEGER NOT NULL DEFAULT 0,
  is_qualified BOOLEAN NOT NULL DEFAULT FALSE,
  median_views INTEGER NOT NULL DEFAULT 0,
  ratio_wl TEXT NOT NULL DEFAULT '0-0',
  subgrades_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_metrics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  advanced_metrics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  feed_card_metrics_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  top5_subline TEXT,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, grading_period_id, model_version)
);
CREATE INDEX IF NOT EXISTS idx_account_grades_leaderboard
  ON account_grades (position_group_id, grading_period_id, is_qualified DESC, overall_grade DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_account_grades_overall
  ON account_grades (grading_period_id, is_qualified DESC, power_score DESC NULLS LAST);

CREATE TABLE IF NOT EXISTS ingestion_runs (
  id BIGSERIAL PRIMARY KEY,
  source TEXT NOT NULL,
  run_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  records_processed INTEGER NOT NULL DEFAULT 0,
  api_calls_used INTEGER NOT NULL DEFAULT 0,
  meta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS lite_grade_cache (
  username_lower TEXT PRIMARY KEY,
  x_user_id TEXT,
  username TEXT NOT NULL,
  display_name TEXT,
  profile_image_url_400 TEXT,
  followers_count INTEGER DEFAULT 0,
  position_slug TEXT,
  overall_grade NUMERIC(4,1),
  tier TEXT NOT NULL DEFAULT 'Not Enough Posts',
  qualifying_posts_n INTEGER NOT NULL DEFAULT 0,
  is_qualified BOOLEAN NOT NULL DEFAULT FALSE,
  median_views INTEGER NOT NULL DEFAULT 0,
  ratio_wl TEXT NOT NULL DEFAULT '0-0',
  feed_card_metrics_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  subgrades_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_metrics_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lite_grade_cache_expires ON lite_grade_cache (expires_at);

CREATE TABLE IF NOT EXISTS lite_grade_requests (
  id BIGSERIAL PRIMARY KEY,
  username_lower TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'completed', 'cached', 'rate_limited', 'daily_cap_hit', 'opted_out')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_lite_grade_requests_ip ON lite_grade_requests (ip_hash, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_lite_grade_requests_status ON lite_grade_requests (status, requested_at ASC);

CREATE TABLE IF NOT EXISTS grade_opt_outs (
  username_lower TEXT PRIMARY KEY,
  x_user_id TEXT,
  reason TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_subscribers (
  id BIGSERIAL PRIMARY KEY,
  email_lower TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL DEFAULT 'web',
  subscribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
