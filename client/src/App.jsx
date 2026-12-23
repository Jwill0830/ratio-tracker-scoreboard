import React, { useEffect, useState } from 'react';

function navigate(to, setPath) {
  window.history.pushState({}, '', to);
  setPath(window.location.pathname);
  window.scrollTo(0, 0);
}

function fmtNum(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

const STATUS_TEXT = {
  offseason: 'Offseason',
  pending: 'Pending First Pull',
  not_enough_posts: 'Not Enough Posts',
  not_on_slate: 'Not on Current Slate',
};

function statusOf(e) {
  if (e?.status) return e.status;
  if (e?.roster_status === 'offseason' || e?.advanced_metrics_json?.status === 'offseason') return 'offseason';
  if (e?.is_qualified && e?.overall_grade !== null && e?.overall_grade !== undefined) return 'graded';
  if (e?.roster_status === 'reserve') return 'not_on_slate';
  if (!e || e.qualifying_posts_n === null || e.qualifying_posts_n === undefined) return 'pending';
  return 'not_enough_posts';
}

function fmtViews(v) {
  if (v === null || v === undefined) return '—';
  return fmtNum(v);
}

function GradeBadge({ grade, isQualified, tierBadge, status }) {
  const fill = tierBadge?.fill || '#334155';
  const text = tierBadge?.text || '#F8FAFC';
  const graded = isQualified && grade !== null && grade !== undefined && (!status || status === 'graded');
  const label = graded ? Number(grade).toFixed(1) : '—';
  const tierLabel = graded ? (tierBadge?.label || 'UNGRADED') : (tierBadge?.label || (STATUS_TEXT[status] || 'Pending First Pull').toUpperCase());
  return (
    <span className="grade-pill tabular" style={{ background: fill, color: text }}>
      {label}
      <span style={{ fontSize: tierLabel.length > 12 ? 10 : 13, fontWeight: 700, opacity: 0.9 }}>{tierLabel}</span>
    </span>
  );
}

function SubscribeBox({ source }) {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e) {
    e.preventDefault();
    setMsg('');
    const res = await fetch('/api/v1/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, source }),
    });
    const data = await res.json();
    if (res.ok) {
      setMsg('Subscribed! We will send weekly XFocus Power Rankings.');
      setEmail('');
    } else {
      setMsg(data.error || 'Could not subscribe.');
    }
  }
  return (
    <form onSubmit={submit} className="grade-form" style={{ marginTop: 12 }}>
      <input className="input" type="email" required placeholder="you@domain.com for weekly rankings" value={email} onChange={(e) => setEmail(e.target.value)} />
      <button className="btn btn-secondary" type="submit">Notify Me</button>
      {msg && <div className="muted" style={{ width: '100%' }}>{msg}</div>}
    </form>
  );
}

function LeaderboardRows({ entries, onNav, isGlobal = false }) {
  if (!entries.length) return <div className="card muted">No accounts match this filter yet.</div>;
  return (
    <div className="board-list">
      {entries.map((e, i) => (
        <a key={e.x_user_id} href={`/u/${e.username}`} onClick={(ev) => { ev.preventDefault(); onNav(`/u/${e.username}`); }} className="board-row">
          <div className="rank-num tabular">{e.is_qualified ? `#${isGlobal ? (i + 1) : (e.rank_position || i + 1)}` : '—'}</div>
          <img className="avatar" src={e.profile_image_url_400 || '/xf-logo.svg'} alt={e.username} loading="lazy" />
          <div>
            <div className="row-name">
              <span>{e.display_name}</span>
              <span className="muted">@{e.username}</span>
              <span className="tier-tag" style={{ background: '#171D2B', color: '#94A3B8' }}>{e.position_display_name}</span>
            </div>
            <div className="row-sub tabular">
              {statusOf(e) === 'graded'
                ? (e.top5_subline || `${fmtViews(e.median_views)} median views · ${fmtNum(e.followers_count)} followers`)
                : statusOf(e) === 'offseason'
                  ? `${fmtNum(e.followers_count)} followers · League currently in offseason`
                  : statusOf(e) === 'pending'
                    ? `${fmtNum(e.followers_count)} followers · Pending first pull`
                    : statusOf(e) === 'not_on_slate'
                      ? `${fmtNum(e.followers_count)} followers · Not on current graded slate`
                      : `${e.qualifying_posts_n} mature posts · ${fmtNum(e.followers_count)} followers · Not Enough Posts`}
            </div>
          </div>
          <GradeBadge grade={e.overall_grade} isQualified={e.is_qualified} tierBadge={e.tier_badge} status={statusOf(e)} />
        </a>
      ))}
    </div>
  );
}

export default function App() {
  const [path, setPath] = useState(window.location.pathname);
  const [positions, setPositions] = useState([]);
  const [entries, setEntries] = useState([]);
  const [handleInput, setHandleInput] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [profile, setProfile] = useState(null);
  const [liteResult, setLiteResult] = useState(null);
  const [highlights, setHighlights] = useState([]);
  const [overview, setOverview] = useState([]);
  const [loading, setLoading] = useState(false);

  const onNav = (to) => navigate(to, setPath);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    fetch('/api/v1/positions').then((r) => r.json()).then((d) => setPositions(d.positions || []));
    fetch('/api/v1/positions/overview?limit=5').then((r) => r.json()).then((d) => setOverview(d.positions || [])).catch(() => setOverview([]));
  }, []);

  const posMatch = path.match(/^\/positions\/([a-z0-9-]+)$/);
  const userMatch = path.match(/^\/u\/([A-Za-z0-9_]+)$/);
  const gradeMatch = path.match(/^\/grade\/([A-Za-z0-9_]+)$/);

  useEffect(() => {
    setLoading(true);
    if (posMatch) {
      fetch(`/api/v1/leaderboards?position=${encodeURIComponent(posMatch[1])}&limit=50`)
        .then((r) => r.json())
        .then((d) => setEntries(d.entries || []))
        .finally(() => setLoading(false));
    } else if (path === '/' || path === '/rankings') {
      const q = searchInput ? `&search=${encodeURIComponent(searchInput)}` : '';
      fetch(`/api/v1/leaderboards?limit=30${q}`)
        .then((r) => r.json())
        .then((d) => setEntries(d.entries || []))
        .finally(() => setLoading(false));
    } else if (userMatch) {
      setProfile(null);
      fetch(`/api/v1/accounts/${encodeURIComponent(userMatch[1])}`)
        .then((r) => (r.ok ? r.json() : { notFound: true }))
        .then((d) => setProfile(d))
        .finally(() => setLoading(false));
    } else if (gradeMatch) {
      setLiteResult(null);
      fetch(`/api/v1/grade/${encodeURIComponent(gradeMatch[1])}`)
        .then((r) => r.json())
        .then((d) => setLiteResult(d))
        .finally(() => setLoading(false));
    } else if (path.startsWith('/hall-of-fame')) {
      fetch('/api/v1/highlights')
        .then((r) => r.json())
        .then((d) => setHighlights(d.highlights || []))
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [path, searchInput]);

  function submitGradeLookup(e) {
    e.preventDefault();
    const clean = handleInput.replace(/^@/, '').trim();
    if (!clean) return;
    setHandleInput('');
    onNav(`/grade/${clean}`);
  }

  return (
    <>
      <nav className="nav">
        <div className="nav-inner">
          <a href="/" className="brand" onClick={(e) => { e.preventDefault(); onNav('/'); }}>
            <img src="/xf-logo.svg" alt="XFocus" />
            <span className="brand-name">XFOCUS</span>
          </a>
          <div className="nav-links">
            <a href="/rankings" className={path === '/rankings' ? 'active' : ''} onClick={(e) => { e.preventDefault(); onNav('/rankings'); }}>Rankings</a>
            <a href="/positions/sports-teams" className={posMatch ? 'active' : ''} onClick={(e) => { e.preventDefault(); onNav('/positions/sports-teams'); }}>Positions</a>
            <a href="/hall-of-fame" className={path.startsWith('/hall-of-fame') ? 'active' : ''} onClick={(e) => { e.preventDefault(); onNav('/hall-of-fame'); }}>Hall of Fame</a>
            <a href="/methodology" className={path === '/methodology' ? 'active' : ''} onClick={(e) => { e.preventDefault(); onNav('/methodology'); }}>Methodology</a>
          </div>
        </div>
      </nav>

      <main className="container">
        {(path === '/' || path === '/rankings') && (
          <>
            <section className="hero">
              <h1>PRO-GRADE ANALYTICS FOR X.</h1>
              <p>0–100 grades across 13 position groups and 130 in-season tracked accounts. Signal over follower count — anchored at <strong>65 = position avg</strong>.</p>
              <form className="grade-form" onSubmit={submitGradeLookup}>
                <input className="input" placeholder="Grade any X handle (e.g. Chiefs, tobi, sama)" value={handleInput} onChange={(e) => setHandleInput(e.target.value)} />
                <button className="btn" type="submit">Grade Handle</button>
              </form>
            </section>

            <div className="section-title">
              <h2>13 POSITION GROUPS</h2>
              <span className="muted">130 in-season accounts</span>
            </div>
            <div className="pills">
              {positions.map((p) => (
                <a key={p.slug} href={`/positions/${p.slug}`} className="pill" onClick={(e) => { e.preventDefault(); onNav(`/positions/${p.slug}`); }}>
                  {p.display_name} ({p.account_count})
                </a>
              ))}
            </div>

            {path === '/' && overview.length > 0 && (
              <>
                <div className="section-title">
                  <h2>TOP 5 BY POSITION</h2>
                  <span className="muted">Top 5 of each category's graded Top 10 · 65 = position avg</span>
                </div>
                <div className="top5-grid">
                  {overview.map((p) => (
                    <div className="card top5-card" key={p.slug}>
                      <div className="top5-head">
                        <a href={`/positions/${p.slug}`} onClick={(e) => { e.preventDefault(); onNav(`/positions/${p.slug}`); }}>{p.display_name}</a>
                        <span className="muted" style={{ fontSize: 11 }}>{p.window_type === 'rolling_30d' ? 'Rolling 30 days' : 'This week'}</span>
                      </div>
                      {p.top.length === 0 && <div className="muted">Pending first pull</div>}
                      {p.top.map((t, i) => (
                        <a key={t.x_user_id} className="top5-row" href={`/u/${t.username}`} onClick={(e) => { e.preventDefault(); onNav(`/u/${t.username}`); }}>
                          <span className="rank-num tabular">#{t.rank_position || i + 1}</span>
                          <img className="avatar avatar-sm" src={t.profile_image_url_400 || '/xf-logo.svg'} alt={t.username} loading="lazy" />
                          <span className="top5-name">{t.display_name}<span className="muted"> @{t.username}</span></span>
                          <span className="top5-grade tabular" style={{ background: t.tier_badge?.fill || '#334155', color: t.tier_badge?.text || '#F8FAFC' }}>{Number(t.overall_grade).toFixed(1)}</span>
                        </a>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="section-title">
              <h2>POWER RANKINGS</h2>
              <input className="input" style={{ maxWidth: 260, padding: '8px 12px', fontSize: 13 }} placeholder="Filter by name or @handle..." value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
            </div>
            {loading ? <div className="card muted">Loading rankings...</div> : <LeaderboardRows entries={entries} onNav={onNav} isGlobal={true} />}
          </>
        )}

        {posMatch && (
          <>
            <div className="pills">
              {positions.map((p) => (
                <a key={p.slug} href={`/positions/${p.slug}`} className={`pill ${p.slug === posMatch[1] ? 'active' : ''}`} onClick={(e) => { e.preventDefault(); onNav(`/positions/${p.slug}`); }}>
                  {p.display_name}
                </a>
              ))}
            </div>
            <div className="section-title">
              <h2>{(positions.find((p) => p.slug === posMatch[1])?.display_name || posMatch[1]).toUpperCase()} LEADERBOARD</h2>
              <span className="muted">65 = position avg</span>
            </div>
            {loading ? <div className="card muted">Loading position board...</div> : <LeaderboardRows entries={entries} onNav={onNav} />}
          </>
        )}

        {userMatch && (
          <section className="card">
            {loading && <div className="muted">Loading profile...</div>}
            {!loading && profile?.notFound && (
              <div>
                <h2 className="display-font">@{userMatch[1]} is not on the current XFocus slate yet.</h2>
                <p className="muted">Run an on-demand Lite Grade instead:</p>
                <button className="btn" onClick={() => onNav(`/grade/${userMatch[1]}`)}>Run Lite Grade for @{userMatch[1]}</button>
              </div>
            )}
            {!loading && profile?.account && (
              <>
                <div className="profile-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <img className="avatar avatar-lg" src={profile.account.profile_image_url_400 || '/xf-logo.svg'} alt={profile.account.username} />
                    <div>
                      <h1 className="display-font" style={{ margin: 0, fontSize: 40 }}>{profile.account.display_name}</h1>
                      <div className="muted">
                        @{profile.account.username} · {fmtNum(profile.account.followers_count)} followers ·{' '}
                        <a href={`/positions/${profile.account.position_slug}`} style={{ color: '#00E58B' }} onClick={(e) => { e.preventDefault(); onNav(`/positions/${profile.account.position_slug}`); }}>
                          {profile.account.position_display_name}
                        </a>
                      </div>
                    </div>
                  </div>
                  <div className="hero-grade-box" style={{ borderColor: profile.latest_grade?.tier_badge?.fill || '#334155' }}>
                    <div className="muted" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em' }}>XFOCUS GRADE</div>
                    <div className="hero-grade-num tabular" style={{ color: profile.latest_grade?.tier_badge?.fill || '#94A3B8' }}>
                      {profile.latest_grade?.is_qualified ? Number(profile.latest_grade.overall_grade).toFixed(1) : '—'}
                    </div>
                    <div className="muted" style={{ fontWeight: 700 }}>{profile.latest_grade?.is_qualified ? profile.latest_grade?.tier_badge?.label : (profile.status_badge?.label || profile.latest_grade?.tier_badge?.label || 'PENDING FIRST PULL')}</div>
                    {!profile.latest_grade?.is_qualified && (profile.status_badge?.subtitle || profile.latest_grade?.tier_badge?.subtitle) && (
                      <div className="muted" style={{ fontSize: 11 }}>{profile.status_badge?.subtitle || profile.latest_grade?.tier_badge?.subtitle}</div>
                    )}
                    {profile.latest_grade?.is_qualified && profile.latest_grade?.window_type === 'rolling_30d' && (
                      <div className="muted" style={{ fontSize: 11 }}>Rolling 30-day grade</div>
                    )}
                  </div>
                </div>

                {!profile.latest_grade && (
                  <div className="metrics-grid">
                    {['Median Views', 'Reach Punch', 'Efficiency'].map((l) => (
                      <div className="metric-tile" key={l}>
                        <div className="metric-label">{l}</div>
                        <div className="metric-val tabular">—</div>
                      </div>
                    ))}
                  </div>
                )}

                {profile.latest_grade && (
                  <>
                    <div className="metrics-grid">
                      {(profile.latest_grade.feed_card_metrics || []).map((m) => (
                        <div className="metric-tile" key={m.label}>
                          <div className="metric-label">{m.label}</div>
                          <div className="metric-val tabular">{m.value}</div>
                        </div>
                      ))}
                    </div>

                    {profile.latest_grade.is_qualified && profile.latest_grade.subgrades_json && (
                      <>
                        <div className="section-title"><h2>6-METRIC WEB BREAKDOWN</h2><span className="muted">65 = position avg</span></div>
                        <div className="metrics-grid metrics-grid-3">
                          {Object.entries(profile.latest_grade.subgrades_json).map(([k, v]) => (
                            <div className="metric-tile" key={k}>
                              <div className="metric-label">{profile.web_labels?.[k] || k}</div>
                              <div className="metric-val tabular">{Number(v).toFixed(1)}</div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    <div style={{ marginTop: 22, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <a
                        className="btn"
                        target="_blank"
                        rel="noreferrer"
                        href={`https://x.com/intent/tweet?text=${encodeURIComponent(`@${profile.account.username} scored ${profile.latest_grade.is_qualified ? Number(profile.latest_grade.overall_grade).toFixed(1) : (profile.status_badge?.display || 'Not Enough Posts')} on @XFocusHQ:`)}&url=${encodeURIComponent(window.location.href)}`}
                      >
                        Share on X
                      </a>
                      <button className="btn btn-secondary" onClick={() => navigator.clipboard?.writeText(window.location.href)}>Copy Profile Link</button>
                    </div>
                    <img className="og-preview" src={`/api/v1/og/u/${profile.account.username}.png`} alt="Shareable XFocus Card" />
                  </>
                )}
              </>
            )}
          </section>
        )}

        {gradeMatch && (
          <section className="card">
            <h1 className="display-font" style={{ marginTop: 0, fontSize: 38 }}>LITE GRADE: @{gradeMatch[1]}</h1>
            {loading && <div className="muted">Checking roster & cache...</div>}
            {!loading && liteResult?.status === 'ready' && (
              <>
                <p className="muted">Source: {liteResult.source === 'roster' ? 'Official XFocus roster (instant)' : '24h Lite Grade cache'}</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                  <GradeBadge grade={liteResult.grade?.overall_grade} isQualified={liteResult.grade?.is_qualified} tierBadge={liteResult.grade?.tier_badge} />
                  {liteResult.source === 'roster' && (
                    <button className="btn btn-secondary" onClick={() => onNav(`/u/${liteResult.handle}`)}>Open Full Profile</button>
                  )}
                  <a
                    className="btn"
                    target="_blank"
                    rel="noreferrer"
                    href={`https://x.com/intent/tweet?text=${encodeURIComponent(`Checked @${liteResult.handle} on @XFocusHQ:`)}&url=${encodeURIComponent(window.location.href)}`}
                  >
                    Share on X
                  </a>
                </div>
                <img className="og-preview" src={`/api/v1/og/grade/${liteResult.handle}.png`} alt="Lite Grade Card" />
              </>
            )}
            {!loading && liteResult && liteResult.status !== 'ready' && (
              <div>
                <p style={{ fontSize: 16 }}>{liteResult.message}</p>
                <SubscribeBox source={`lite-grade-${liteResult.status}`} />
              </div>
            )}
          </section>
        )}

        {path.startsWith('/hall-of-fame') && (
          <section>
            <div className="section-title">
              <h2>RATIO & DUNK HALL OF FAME</h2>
              <span className="muted">Editorial mega-replier guardrail active (&gt;10× follower ratio requires review)</span>
            </div>
            {highlights.length === 0 ? (
              <div className="card muted">No verified public ratios published yet. Pending highlights flagged under the mega-replier guardrail stay held until editorial review.</div>
            ) : (
              <div className="board-list">
                {highlights.map((h) => (
                  <div className="card" key={h.id}>
                    <strong>{h.ratio_multiplier}× {h.event_type === 'reply_dunk' ? 'DUNK' : 'CLASSIC RATIO'}</strong> — @{h.dunk_username || 'Replies'} vs @{h.target_username}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {path === '/methodology' && (
          <section className="card">
            <h1 className="display-font" style={{ marginTop: 0, fontSize: 40 }}>XFOCUS METHODOLOGY (v1.2-LOCKED)</h1>
            <p className="muted" style={{ fontSize: 15, lineHeight: 1.6 }}>
              Every account is graded on a transparent <strong>0–100 scale</strong> normalized within its position group so <strong>65.0 = position average</strong>.
              Follower count never buys #1. Accounts with fewer than 5 mature (&ge;24h) non-retweet posts in a weekly window receive <strong>Not Enough Posts</strong>.
            </p>
            <div className="metrics-grid metrics-grid-3">
              {[
                ['ELITE', '90.0 – 100', '#00E58B', '#04150E'],
                ['ALL-PRO', '80.0 – 89.9', '#38BDF8', '#04131D'],
                ['STARTER', '70.0 – 79.9', '#A3E635', '#101904'],
                ['AVERAGE', '60.0 – 69.9', '#FACC15', '#1C1603'],
                ['BELOW AVG', '50.0 – 59.9', '#FB923C', '#1E0E03'],
                ['POOR', '0.0 – 49.9', '#F43F5E', '#FFFFFF'],
              ].map(([name, range, bg, fg]) => (
                <div className="metric-tile" key={name} style={{ borderLeft: `4px solid ${bg}` }}>
                  <div className="metric-label" style={{ color: bg }}>{name}</div>
                  <div className="metric-val tabular">{range}</div>
                </div>
              ))}
            </div>
            <p className="muted" style={{ marginTop: 20 }}>
              <strong>Non-Partisan Policy:</strong> Politicians and Media/Pundits rosters enforce strict 50/50 (&plusmn;1) ideological parity and pure quantitative scoring with zero editorial sentiment adjustments.
            </p>
          </section>
        )}

        <footer className="footer">
          <span>XFocus (@XFocusHQ) · 65 = position avg</span>
          <span className="footer-links">
            <a href="https://xfocushq.com" target="_blank" rel="noreferrer">xfocushq.com</a>
            {' · '}
            <a href="/methodology" onClick={(e) => { e.preventDefault(); onNav('/methodology'); }}>Methodology</a>
            {' · '}
            <a href="/hall-of-fame" onClick={(e) => { e.preventDefault(); onNav('/hall-of-fame'); }}>Hall of Fame</a>
            {' · '}
            <a href="/methodology#opt-out" onClick={(e) => { e.preventDefault(); onNav('/methodology'); }}>Opt Out</a>
          </span>
        </footer>
      </main>
    </>
  );
}
