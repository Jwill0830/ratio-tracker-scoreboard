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

export function getGradeTier(grade, isQualified = true) {
  const tokens = loadTokens();
  if (!isQualified || grade === null || grade === undefined || Number.isNaN(Number(grade))) {
    return {
      id: 'insufficient',
      label: tokens.labels?.status?.insufficientPosts?.toUpperCase() || 'NOT ENOUGH POSTS',
      display: tokens.labels?.status?.insufficientPosts || 'Not Enough Posts',
      fill: '#334155',
      text: '#F8FAFC',
    };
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

export function buildFeedCardMetrics(row, positionSlug = '') {
  if (Array.isArray(row.feed_card_metrics_json) && row.feed_card_metrics_json.length === 3) {
    return row.feed_card_metrics_json;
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
    const eePct = raw.ee !== undefined ? `${(Number(raw.ee) * 100).toFixed(1)}% eng/view` : '—';
    thirdMetric = { label: 'Efficiency', value: eePct };
  } else {
    thirdMetric = { label: 'Ratio Record', value: ratioWl };
  }

  return [
    { label: 'Median Views', value: formatCompact(row.median_views || 0) },
    { label: 'Reach Punch', value: sub.rfp !== undefined ? Number(sub.rfp).toFixed(1) : '—' },
    thirdMetric,
  ];
}
