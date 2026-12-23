import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_TOKENS_PATH = path.join(__dirname, '..', 'data', 'tokens.json');
const DEFAULT_TOKENS_PATH = process.env.XFOCUS_TOKENS_PATH || (fs.existsSync(BUNDLED_TOKENS_PATH) ? BUNDLED_TOKENS_PATH : '/workspace/xfocus/creative/tokens.json');

let cachedTokens = null;

export function loadTokens() {
  if (cachedTokens) return cachedTokens;
  const candidate = fs.existsSync(DEFAULT_TOKENS_PATH)
    ? DEFAULT_TOKENS_PATH
    : path.join(__dirname, 'tokens.fallback.json');
  cachedTokens = JSON.parse(fs.readFileSync(candidate, 'utf8'));
  return cachedTokens;
}

export function getPublicBaseUrl() {
  const raw = process.env.PUBLIC_BASE_URL || 'https://xfocushq.com';
  return raw.replace(/\/+$/, '');
}

export const STATUS_BADGES = {
  offseason: { id: 'offseason', label: 'OFFSEASON', display: 'Offseason', subtitle: 'League currently in offseason', fill: '#1E3A5F', text: '#F8FAFC' },
  pending: { id: 'pending', label: 'PENDING FIRST PULL', display: 'Pending First Pull', subtitle: 'Awaiting first data pull', fill: '#334155', text: '#F8FAFC' },
  not_enough_posts: { id: 'insufficient', label: 'NOT ENOUGH POSTS', display: 'Not Enough Posts', subtitle: 'Minimum 5 mature posts required', fill: '#334155', text: '#F8FAFC' },
  not_on_slate: { id: 'not_on_slate', label: 'NOT ON CURRENT SLATE', display: 'Not on Current Slate', subtitle: 'Not in this week\'s graded Top 10 slate', fill: '#334155', text: '#F8FAFC' },
};

/**
 * Resolve display status for an account/grade row.
 * gradeRow may be null (never pulled). account may carry roster_status.
 */
export function resolveStatus(gradeRow, account = null) {
  const rosterStatus = (account && account.roster_status) || (gradeRow && gradeRow.roster_status) || null;
  const adv = (gradeRow && gradeRow.advanced_metrics_json) || {};
  if (rosterStatus === 'offseason' || adv.status === 'offseason' || (gradeRow && gradeRow.tier === 'Offseason')) return 'offseason';
  if (gradeRow && gradeRow.is_qualified && gradeRow.overall_grade !== null && gradeRow.overall_grade !== undefined) return 'graded';
  if (rosterStatus === 'reserve') return 'not_on_slate';
  if (!gradeRow || gradeRow.qualifying_posts_n === null || gradeRow.qualifying_posts_n === undefined) return 'pending';
  return 'not_enough_posts';
}

export function getGradeTier(grade, isQualified = true, status = null) {
  const tokens = loadTokens();
  if (status && status !== 'graded' && STATUS_BADGES[status]) {
    return { ...STATUS_BADGES[status] };
  }
  if (!isQualified || grade === null || grade === undefined || Number.isNaN(Number(grade))) {
    return { ...STATUS_BADGES.not_enough_posts };
  }
  const n = Number(grade);
  for (const tier of tokens.gradeTiers) {
    if (n >= tier.min && n <= tier.max + 0.05) {
      return { ...tier, display: tier.label };
    }
  }
  const fallback = tokens.gradeTiers[tokens.gradeTiers.length - 1];
  return { ...fallback, display: fallback.label };
}

export function formatCompact(num) {
  const n = Number(num || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2).replace(/\.0+$/, '')}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.round(n));
}

/** Viewer-facing Engagement Rate: plain percent, no eng/view jargon. */
export function formatEngagementRate(rawEe) {
  if (rawEe === undefined || rawEe === null || rawEe === '') return '—';
  const n = Number(rawEe);
  if (!Number.isFinite(n)) return '—';
  return `${(n * 100).toFixed(1)}%`;
}

function rewriteFeedMetric(metric) {
  const label = String(metric?.label ?? '');
  let value = metric?.value;
  if (typeof value === 'string') {
    value = value.replace(/\s*eng\/view\b/gi, '').trim() || '—';
  }
  if (/^(efficiency|engagement rate)$/i.test(label)) {
    return { label: 'Engagement Rate', value: value ?? '—' };
  }
  return { label, value: value ?? '—' };
}

export function buildFeedCardMetrics(row, positionSlug = '') {
  if (Array.isArray(row.feed_card_metrics_json) && row.feed_card_metrics_json.length === 3) {
    return row.feed_card_metrics_json.map(rewriteFeedMetric);
  }
  const sub = row.subgrades_json || {};
  const raw = row.raw_metrics_json || {};
  const ratioWl = row.ratio_wl || '0-0';
  const [wStr = '0', lStr = '0'] = String(ratioWl).split('-');
  const totalRatios = (parseInt(wStr, 10) || 0) + (parseInt(lStr, 10) || 0);

  const isReplyGuy = positionSlug === 'reply-guys';
  let thirdMetric;
  if (isReplyGuy) {
    const oidPct = raw.oid !== undefined ? `${(Number(raw.oid) * 100).toFixed(1)}%` : (sub.oid !== undefined ? Number(sub.oid).toFixed(1) : '—');
    thirdMetric = { label: 'Dunk Rate', value: oidPct };
  } else if (totalRatios === 0) {
    thirdMetric = { label: 'Engagement Rate', value: formatEngagementRate(raw.ee) };
  } else {
    thirdMetric = { label: 'Ratio Record', value: ratioWl };
  }

  const medianViews = row.median_views === null || row.median_views === undefined
    ? '—'
    : (!row.is_qualified && Number(row.median_views) === 0 && !(Number(row.qualifying_posts_n) > 0))
      ? '—'
      : formatCompact(row.median_views);
  return [
    { label: 'Median Views', value: medianViews },
    { label: 'Reach Punch', value: sub.rfp !== undefined ? Number(sub.rfp).toFixed(1) : '—' },
    thirdMetric,
  ];
}
