import { Resvg } from '@resvg/resvg-js';
import { loadTokens, getGradeTier, getPublicBaseUrl, buildFeedCardMetrics, formatCompact } from './tokens.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanHostUrl(pathSuffix = '') {
  const base = getPublicBaseUrl().replace(/^https?:\/\//, '');
  return `${base}${pathSuffix}`;
}

export function renderAccountCardSvg(account, gradeRow, options = {}) {
  const tokens = loadTokens();
  const c = tokens.colors;
  const isLite = Boolean(options.isLite);
  const isQualified = gradeRow ? Boolean(gradeRow.is_qualified) : false;
  const score = isQualified && gradeRow?.overall_grade !== null && gradeRow?.overall_grade !== undefined
    ? Number(gradeRow.overall_grade).toFixed(1)
    : '—';
  const tier = getGradeTier(gradeRow?.overall_grade, isQualified);
  const metrics = gradeRow
    ? buildFeedCardMetrics(gradeRow, account.position_slug || '')
    : [
        { label: 'Median Views', value: '—' },
        { label: 'Reach Punch', value: '—' },
        { label: 'Efficiency', value: '—' },
      ];

  const handle = account.username || account.handle || 'unknown';
  const displayName = account.display_name || `@${handle}`;
  const posName = account.position_display_name || (isLite ? 'On-Demand Lite Grade' : 'XFocus Profile');
  const followers = account.followers_count ? `${formatCompact(account.followers_count)} followers` : '';
  const rankBadge = isQualified && gradeRow?.rank_position
    ? `#${gradeRow.rank_position} ${posName.toUpperCase()}`
    : posName.toUpperCase();
  const footerUrl = cleanHostUrl(isLite ? `/grade/${handle}` : `/u/${handle}`);
  const anchor = tokens.brand?.methodologyAnchor || '65 = position avg';

  const tilesSvg = metrics.slice(0, 3).map((m, idx) => {
    const x = 56 + idx * 368;
    const value = String(m.value ?? '—');
    const valueSize = value.length > 10 ? 34 : value.length > 7 ? 42 : 52;
    return `
      <rect x="${x}" y="438" width="352" height="148" rx="12" fill="${c.bg.elevated}" stroke="${c.border.subtle}" stroke-width="1.5"/>
      <text x="${x + 26}" y="484" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="22" font-weight="600" letter-spacing="0.5">${esc(m.label.toUpperCase())}</text>
      <text x="${x + 26}" y="550" fill="${c.text.primary}" font-family="Barlow Condensed, sans-serif" font-size="${valueSize}" font-weight="800">${esc(value)}</text>
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <rect width="1200" height="675" fill="${c.bg.canvas}"/>
  <rect x="28" y="28" width="1144" height="619" rx="18" fill="${c.bg.surface}" stroke="${c.border.subtle}" stroke-width="2"/>
  <rect x="28" y="28" width="1144" height="6" rx="3" fill="${c.brand.emerald}"/>

  <!-- Header -->
  <text x="56" y="88" fill="${c.brand.emerald}" font-family="Barlow Condensed, sans-serif" font-size="34" font-weight="800" letter-spacing="1.5">XFOCUS</text>
  <text x="214" y="88" fill="${c.text.muted}" font-family="Inter, sans-serif" font-size="22" font-weight="500">@XFocusHQ</text>
  <rect x="780" y="56" width="364" height="44" rx="22" fill="${c.bg.elevated}" stroke="${c.border.strong}" stroke-width="1.5"/>
  <text x="962" y="85" text-anchor="middle" fill="${c.text.primary}" font-family="Inter, sans-serif" font-size="19" font-weight="700" letter-spacing="0.8">${esc(rankBadge)}</text>

  <!-- Identity (Left) -->
  <text x="56" y="205" fill="${c.text.primary}" font-family="Barlow Condensed, sans-serif" font-size="68" font-weight="800">${esc(displayName.slice(0, 22))}</text>
  <text x="56" y="256" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="30" font-weight="500">@${esc(handle)}${followers ? `  ·  ${esc(followers)}` : ''}</text>

  <!-- Status / Tier Pill -->
  <rect x="56" y="294" width="230" height="54" rx="27" fill="${tier.fill}"/>
  <text x="171" y="330" text-anchor="middle" fill="${tier.text}" font-family="Barlow Condensed, sans-serif" font-size="32" font-weight="800" letter-spacing="1.2">${esc(tier.label)}</text>
  <text x="308" y="330" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="22" font-weight="500">${isQualified ? `${gradeRow.qualifying_posts_n || 0} mature posts graded` : 'Minimum 5 mature posts required'}</text>

  <!-- Hero Grade Box (Right) -->
  <rect x="850" y="138" width="294" height="252" rx="16" fill="${c.bg.elevated}" stroke="${tier.fill}" stroke-width="3"/>
  <text x="997" y="182" text-anchor="middle" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="20" font-weight="700" letter-spacing="1.5">XFOCUS GRADE</text>
  <text x="997" y="320" text-anchor="middle" fill="${tier.fill}" font-family="Barlow Condensed, sans-serif" font-size="136" font-weight="900">${esc(score)}</text>
  <text x="997" y="366" text-anchor="middle" fill="${c.text.muted}" font-family="Inter, sans-serif" font-size="19" font-weight="600">0–100 SCALE</text>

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
  const top5 = rows.slice(0, 5);
  const footerUrl = cleanHostUrl(`/positions/${positionGroup.slug}`);
  const anchor = tokens.brand?.methodologyAnchor || '65 = position avg';
  const positionTitle = String(positionGroup.display_name || '').toUpperCase();
  const positionTitleSize = positionTitle.length > 28 ? 24 : positionTitle.length > 18 ? 30 : 36;

  const rowsSvg = top5.map((r, idx) => {
    const y = 148 + idx * 88;
    const tier = getGradeTier(r.overall_grade, r.is_qualified);
    const score = r.is_qualified && r.overall_grade !== null ? Number(r.overall_grade).toFixed(1) : '—';
    const subline = r.top5_subline || `${formatCompact(r.median_views || 0)} views`;
    return `
      <rect x="56" y="${y}" width="1088" height="74" rx="12" fill="${c.bg.elevated}" stroke="${c.border.subtle}" stroke-width="1.5"/>
      <text x="86" y="${y + 49}" fill="${c.brand.emerald}" font-family="Barlow Condensed, sans-serif" font-size="40" font-weight="800">#${idx + 1}</text>
      <text x="158" y="${y + 36}" fill="${c.text.primary}" font-family="Barlow Condensed, sans-serif" font-size="34" font-weight="800">${esc((r.display_name || r.username).slice(0, 26))}</text>
      <text x="158" y="${y + 62}" fill="${c.text.secondary}" font-family="Inter, sans-serif" font-size="20" font-weight="500">@${esc(r.username)}  ·  ${esc(subline)}</text>
      <rect x="976" y="${y + 13}" width="144" height="48" rx="24" fill="${tier.fill}"/>
      <text x="1048" y="${y + 47}" text-anchor="middle" fill="${tier.text}" font-family="Barlow Condensed, sans-serif" font-size="34" font-weight="900">${esc(score)}</text>
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <rect width="1200" height="675" fill="${c.bg.canvas}"/>
  <rect x="28" y="28" width="1144" height="619" rx="18" fill="${c.bg.surface}" stroke="${c.border.subtle}" stroke-width="2"/>
  <rect x="28" y="28" width="1144" height="6" rx="3" fill="${c.brand.emerald}"/>

  <text x="56" y="88" fill="${c.brand.emerald}" font-family="Barlow Condensed, sans-serif" font-size="34" font-weight="800" letter-spacing="1.5">XFOCUS TOP 5</text>
  <text x="360" y="88" fill="${c.text.primary}" font-family="Barlow Condensed, sans-serif" font-size="${positionTitleSize}" font-weight="800">${esc(positionTitle)}</text>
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
