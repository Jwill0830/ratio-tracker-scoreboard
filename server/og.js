import { Resvg } from '@resvg/resvg-js';
import { loadTokens, getGradeTier, getPublicBaseUrl, buildFeedCardMetrics, formatCompact, resolveStatus } from './tokens.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const GRADE_BOX_LEFT = 834;
const GRADE_BOX_CLEARANCE = 28;
const NAME_MAX_RIGHT = GRADE_BOX_LEFT - GRADE_BOX_CLEARANCE;
const NAME_MAX_WIDTH = NAME_MAX_RIGHT - 56;

/** Drop emoji / pictographs that resvg cannot paint (they render as empty tofu boxes). */
export function sanitizeDisplayName(str) {
  return String(str ?? '')
    .replace(/\p{Extended_Pictographic}|\p{Emoji_Presentation}|[\u2600-\u27BF\uFE00-\uFE0F\u200D\u20E3]/gu, '')
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/[\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Conservative width for fallback sans fonts (Barlow Condensed may be missing). */
function estimateTextWidth(text, fontSize, factor = 0.62) {
  return String(text ?? '').length * fontSize * factor;
}

function fitDisplayName(name, maxWidth = NAME_MAX_WIDTH) {
  const raw = String(name ?? '');
  let fontSize = 68;
  const minSize = 40;
  while (fontSize > minSize && estimateTextWidth(raw, fontSize) > maxWidth) {
    fontSize -= 2;
  }
  if (estimateTextWidth(raw, fontSize) <= maxWidth) {
    return { text: raw, fontSize };
  }
  const ellipsis = '…';
  let cut = raw;
  while (cut.length > 1 && estimateTextWidth(`${cut}${ellipsis}`, fontSize) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return { text: `${cut.trimEnd()}${ellipsis}`, fontSize };
}

function fitSubtitle(subtitle, maxWidth) {
  const raw = String(subtitle ?? '');
  let fontSize = 22;
  while (fontSize > 16 && estimateTextWidth(raw, fontSize, 0.56) > maxWidth) {
    fontSize -= 1;
  }
  if (estimateTextWidth(raw, fontSize, 0.56) <= maxWidth) {
    return { text: raw, fontSize };
  }
  const ellipsis = '…';
  let cut = raw;
  while (cut.length > 1 && estimateTextWidth(`${cut}${ellipsis}`, fontSize, 0.56) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return { text: `${cut.trimEnd()}${ellipsis}`, fontSize };
}

function cleanHostUrl(pathSuffix = '') {
  const base = getPublicBaseUrl().replace(/^https?:\/\//, '');
  return `${base}${pathSuffix}`;
}

function metricValueFontSize(value) {
  const len = String(value ?? '').length;
  if (len > 13) return 28;
  if (len > 10) return 32;
  if (len > 7) return 40;
  return 52;
}

function gradeFontSize(score) {
  const len = String(score ?? '').length;
  if (len >= 5) return 84; // 100.0
  if (len >= 4) return 92; // 80.9 / 63.6
  return 104;
}

export function renderAccountCardSvg(account, gradeRow, options = {}) {
  const tokens = loadTokens();
  const c = tokens.colors;
  const isLite = Boolean(options.isLite);
  const isQualified = gradeRow ? Boolean(gradeRow.is_qualified) : false;
  const score = isQualified && gradeRow?.overall_grade !== null && gradeRow?.overall_grade !== undefined
    ? Number(gradeRow.overall_grade).toFixed(1)
    : '—';
  const status = resolveStatus(gradeRow, account);
  const tier = getGradeTier(gradeRow?.overall_grade, isQualified, status);

  // Dynamic status/tier pill: width follows the label so long labels never spill into the subtitle.
  const pillLabel = String(tier.label || '');
  const pillFontSize = pillLabel.length > 12 ? 25 : 32;
  const pillCharW = pillFontSize * 0.52 + 1.2; // Barlow Condensed 800 uppercase + letter-spacing
  const pillWidth = Math.max(170, Math.round(pillLabel.length * pillCharW + 56));
  const subtitleX = 56 + pillWidth + 22;
  const postsN = gradeRow?.qualifying_posts_n;
  let subtitle;
  if (status === 'graded') {
    subtitle = `${postsN || 0} mature posts graded${gradeRow?.advanced_metrics_json?.window_type === 'rolling_30d' || options.windowType === 'rolling_30d' ? ' · rolling 30 days' : ''}`;
  } else if (status === 'not_enough_posts') {
    subtitle = `${postsN ?? 0} mature post${Number(postsN) === 1 ? '' : 's'} · minimum 5 required`;
  } else {
    subtitle = tier.subtitle || '';
  }
  const metrics = gradeRow
    ? buildFeedCardMetrics(gradeRow, account.position_slug || '')
    : [
        { label: 'Median Views', value: '—' },
        { label: 'Reach Punch', value: '—' },
        { label: 'Engagement Rate', value: '—' },
      ];

  const handle = account.username || account.handle || 'unknown';
  const displayName = sanitizeDisplayName(account.display_name || `@${handle}`) || `@${handle}`;
  const fittedName = fitDisplayName(displayName);
  const subtitleMaxBeside = NAME_MAX_RIGHT - subtitleX;
  const subtitleFitsBeside = estimateTextWidth(subtitle, 22, 0.56) <= subtitleMaxBeside;
  const fittedSubtitle = fitSubtitle(subtitle, subtitleFitsBeside ? subtitleMaxBeside : NAME_MAX_WIDTH);
  const subtitleDrawX = subtitleFitsBeside ? subtitleX : 56;
  const subtitleDrawY = subtitleFitsBeside ? 330 : 376;
  const posName = account.position_display_name || (isLite ? 'On-Demand Lite Grade' : 'XFocus Profile');
  const followers = account.followers_count ? `${formatCompact(account.followers_count)} followers` : '';
  const rankBadge = isQualified && gradeRow?.rank_position
    ? `#${gradeRow.rank_position} ${posName.toUpperCase()}`
    : posName.toUpperCase();
  const footerUrl = cleanHostUrl(isLite ? `/grade/${handle}` : `/u/${handle}`);
  const anchor = tokens.brand?.methodologyAnchor || '65 = position avg';
  const gradeSize = gradeFontSize(score);

  const tilesSvg = metrics.slice(0, 3).map((m, idx) => {
    const x = 56 + idx * 368;
    const value = String(m.value ?? '—');
    const valueSize = metricValueFontSize(value);
    return `
      <rect x="${x}" y="438" width="352" height="148" rx="12" fill="${c.bg.elevated}" stroke="${c.border.subtle}" stroke-width="1.5"/>
      <text x="${x + 22}" y="484" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="${String(m.label).length > 14 ? 18 : 22}" font-weight="600" letter-spacing="0.5">${esc(m.label.toUpperCase())}</text>
      <text x="${x + 22}" y="550" fill="${c.text.primary}" font-family="Inter, Barlow Condensed, sans-serif" font-size="${valueSize}" font-weight="800">${esc(value)}</text>
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <rect width="1200" height="675" fill="${c.bg.canvas}"/>
  <rect x="28" y="28" width="1144" height="619" rx="18" fill="${c.bg.surface}" stroke="${c.border.subtle}" stroke-width="2"/>
  <rect x="28" y="28" width="1144" height="6" rx="3" fill="${c.brand.emerald}"/>

  <!-- Header: keep XFOCUS and @XFocusHQ from colliding even with wide fallback fonts -->
  <text x="56" y="88" fill="${c.brand.emerald}" font-family="Barlow Condensed, Inter, sans-serif" font-size="34" font-weight="800" letter-spacing="1.5">XFOCUS</text>
  <text x="248" y="88" fill="${c.text.muted}" font-family="Inter, sans-serif" font-size="22" font-weight="500">@XFocusHQ</text>
  <rect x="780" y="56" width="364" height="44" rx="22" fill="${c.bg.elevated}" stroke="${c.border.strong}" stroke-width="1.5"/>
  <text x="962" y="85" text-anchor="middle" fill="${c.text.primary}" font-family="Inter, sans-serif" font-size="19" font-weight="700" letter-spacing="0.8">${esc(rankBadge)}</text>

  <!-- Identity (Left) -->
  <text x="56" y="205" fill="${c.text.primary}" font-family="Barlow Condensed, Inter, sans-serif" font-size="${fittedName.fontSize}" font-weight="800">${esc(fittedName.text)}</text>
  <text x="56" y="256" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="30" font-weight="500">@${esc(handle)}${followers ? `  ·  ${esc(followers)}` : ''}</text>

  <!-- Status / Tier Pill -->
  <rect x="56" y="294" width="${pillWidth}" height="54" rx="27" fill="${tier.fill}"/>
  <text x="${56 + pillWidth / 2}" y="${pillFontSize < 30 ? 329 : 330}" text-anchor="middle" fill="${tier.text}" font-family="Barlow Condensed, Inter, sans-serif" font-size="${pillFontSize}" font-weight="800" letter-spacing="1.2">${esc(pillLabel)}</text>
  <text x="${subtitleDrawX}" y="${subtitleDrawY}" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="${fittedSubtitle.fontSize}" font-weight="500">${esc(fittedSubtitle.text)}</text>

  <!-- Hero Grade Box (Right) -->
  <rect x="834" y="138" width="310" height="252" rx="16" fill="${c.bg.elevated}" stroke="${tier.fill}" stroke-width="3"/>
  <text x="989" y="182" text-anchor="middle" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="20" font-weight="700" letter-spacing="1.5">XFOCUS GRADE</text>
  <text x="989" y="318" text-anchor="middle" fill="${tier.fill}" font-family="Barlow Condensed, Inter, sans-serif" font-size="${gradeSize}" font-weight="900">${esc(score)}</text>
  <text x="989" y="366" text-anchor="middle" fill="${c.text.muted}" font-family="Inter, sans-serif" font-size="19" font-weight="600">0–100 SCALE</text>

  <!-- 3 Plain-English Metric Tiles -->
  ${tilesSvg}

  <!-- Footer -->
  <text x="56" y="624" fill="${c.text.muted}" font-family="Inter, sans-serif" font-size="20" font-weight="500">${esc(anchor)}  ·  v1.2-locked</text>
  <text x="1144" y="624" text-anchor="end" fill="${c.brand.emerald}" font-family="Inter, sans-serif" font-size="20" font-weight="600">${esc(footerUrl)}</text>
</svg>`;
}

export function renderPositionTop5Svg(positionGroup, rows) {
  const tokens = loadTokens();
  const c = tokens.colors;
  const top5 = rows.filter((r) => r.is_qualified).slice(0, 5);
  const footerUrl = cleanHostUrl(`/positions/${positionGroup.slug}`);
  const anchor = tokens.brand?.methodologyAnchor || '65 = position avg';

  const rowsSvg = top5.map((r, idx) => {
    const y = 148 + idx * 88;
    const tier = getGradeTier(r.overall_grade, r.is_qualified);
    const score = r.is_qualified && r.overall_grade !== null ? Number(r.overall_grade).toFixed(1) : '—';
    const subline = r.top5_subline || `${formatCompact(r.median_views || 0)} views`;
    const name = sanitizeDisplayName(r.display_name || r.username) || r.username;
    return `
      <rect x="56" y="${y}" width="1088" height="74" rx="12" fill="${c.bg.elevated}" stroke="${c.border.subtle}" stroke-width="1.5"/>
      <text x="86" y="${y + 49}" fill="${c.brand.emerald}" font-family="Barlow Condensed, Inter, sans-serif" font-size="40" font-weight="800">#${idx + 1}</text>
      <text x="158" y="${y + 36}" fill="${c.text.primary}" font-family="Barlow Condensed, Inter, sans-serif" font-size="34" font-weight="800">${esc(name.slice(0, 26))}</text>
      <text x="158" y="${y + 62}" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="20" font-weight="500">@${esc(r.username)}  ·  ${esc(subline)}</text>
      <rect x="976" y="${y + 13}" width="144" height="48" rx="24" fill="${tier.fill}"/>
      <text x="1048" y="${y + 47}" text-anchor="middle" fill="${tier.text}" font-family="Barlow Condensed, Inter, sans-serif" font-size="28" font-weight="900">${esc(score)}</text>
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <rect width="1200" height="675" fill="${c.bg.canvas}"/>
  <rect x="28" y="28" width="1144" height="619" rx="18" fill="${c.bg.surface}" stroke="${c.border.subtle}" stroke-width="2"/>
  <rect x="28" y="28" width="1144" height="6" rx="3" fill="${c.brand.emerald}"/>

  <text x="56" y="88" fill="${c.brand.emerald}" font-family="Barlow Condensed, Inter, sans-serif" font-size="34" font-weight="800" letter-spacing="1.5">XFOCUS TOP 5</text>
  <text x="340" y="88" fill="${c.text.primary}" font-family="Barlow Condensed, Inter, sans-serif" font-size="40" font-weight="800">${esc(positionGroup.display_name.toUpperCase())}</text>
  <text x="1144" y="88" text-anchor="end" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="22" font-weight="600">POWER RANKINGS</text>

  ${rowsSvg}

  <text x="56" y="624" fill="${c.text.muted}" font-family="Inter, sans-serif" font-size="20" font-weight="500">${esc(anchor)}  ·  @XFocusHQ</text>
  <text x="1144" y="624" text-anchor="end" fill="${c.brand.emerald}" font-family="Inter, sans-serif" font-size="20" font-weight="600">${esc(footerUrl)}</text>
</svg>`;
}

export function svgToPng(svg) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: {
      loadSystemFonts: true,
      defaultFontFamily: 'Inter',
    },
  });
  return resvg.render().asPng();
}
