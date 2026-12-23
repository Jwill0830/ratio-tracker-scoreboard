-- RT-13 accuracy fixes: allow NULL median_views (unknown / zero posts -> display "—"),
-- and track roster status (active slate / offseason / reserve) per account.
ALTER TABLE account_grades ALTER COLUMN median_views DROP NOT NULL;
ALTER TABLE account_grades ALTER COLUMN median_views DROP DEFAULT;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS roster_status TEXT NOT NULL DEFAULT 'active';
