const PILLARS = [
  {
    name: 'Engagement Rate (Engagement Efficiency)',
    body: 'Engagement Rate, also called Engagement Efficiency, is weighted engagements ÷ views: (1× Likes + 2.5× Bookmarks + 3× Reposts + 2× Quotes) ÷ Views. Profile cards show this as a plain percent such as 2.2%. This measures how strongly viewers react to every impression.',
  },
  {
    name: 'Reach Punch',
    body: 'Median views relative to follower count. This measures whether an account punches above or below its audience size.',
  },
  {
    name: 'Audience Approval',
    body: 'Likes ÷ (Likes + 2× Replies + 1.5× Quotes). This separates genuine audience approval from outrage and backlash.',
  },
  {
    name: 'Ratio & Dunk Record',
    body: 'Classic ratio losses (Replies greater than Likes, with at least 100 replies) versus verified dunk wins (at least 250 reply likes and at least 1.25× the parent post’s likes). A mega-replier guardrail holds any dunk where the replier has more than 10× the parent account’s followers for editorial review.',
  },
  {
    name: 'Consistency',
    body: 'How steadily an account performs across every post in the window, rather than relying on one outlier viral post.',
  },
  {
    name: 'Original Impact & Depth',
    body: 'Bookmark and repost conversion per like — how shareable and save-worthy the content is.',
  },
];

const WEIGHTS = [
  ['Politicians', '20%', '20%', '10%', '25%', '15%', '10%'],
  ['Media & Pundits', '25%', '20%', '15%', '15%', '15%', '10%'],
  ['Sports Teams', '25%', '15%', '20%', '10%', '20%', '10%'],
  ['Sports Media & Insiders', '20%', '20%', '10%', '20%', '15%', '15%'],
  ['Tech Founders', '25%', '20%', '15%', '15%', '15%', '10%'],
  ['AI Researchers & Builders', '30%', '20%', '20%', '10%', '10%', '10%'],
  ['Macro / Finance & Markets', '30%', '15%', '20%', '10%', '15%', '10%'],
  ['Crypto / Web3 Voices', '20%', '20%', '10%', '25%', '10%', '15%'],
  ['Brands', '25%', '15%', '20%', '20%', '10%', '10%'],
  ['Creators & Streamers', '20%', '20%', '15%', '15%', '15%', '15%'],
  ['Podcasters & Long-Form Hosts', '25%', '20%', '15%', '15%', '15%', '10%'],
  ['Breaking News & Viral Aggregators', '20%', '25%', '10%', '15%', '20%', '10%'],
  ['Reply Guys', '25%', '10%', '5%', '20%', '10%', '30%'],
];

const TIERS = [
  ['ELITE', '90–100', '#00E58B', '#04150E'],
  ['ALL-PRO', '80–89', '#38BDF8', '#04131D'],
  ['STARTER', '70–79', '#A3E635', '#101904'],
  ['AVERAGE', '60–69', '#FACC15', '#1C1603'],
  ['BELOW AVERAGE', '50–59', '#FB923C', '#1E0E03'],
  ['POOR', '0–49', '#F43F5E', '#FFFFFF'],
];

export default function Methodology() {
  return (
    <section className="card methodology">
      <h1 className="display-font methodology-title">XFocus Methodology (v1.2-locked)</h1>
      <p className="methodology-lead">
        Every account is graded on a transparent 0–100 scale against peers in its own Position Group.
        A score of <strong>65.0</strong> is the position average. Follower count never buys #1, and there are
        zero subjective overrides and zero AI/LLM sentiment adjustments.
      </p>

      <h2 className="display-font methodology-h2">1. What We Track (Data Collection &amp; Eligibility)</h2>
      <dl className="methodology-list">
        <div>
          <dt>Source</dt>
          <dd>
            100% public X post and profile metrics: impressions/views, likes, replies, reposts, quotes, bookmarks, and follower counts.
            Scoring uses those public numbers only.
          </dd>
        </div>
        <div>
          <dt>Post eligibility</dt>
          <dd>
            Original posts and quote posts count. Pure retweets are excluded. Replies are included for the Reply Guys position.
          </dd>
        </div>
        <div>
          <dt>24-hour maturity rule</dt>
          <dd>Every post must be at least 24 hours old before grading so engagement has settled.</dd>
        </div>
        <div>
          <dt>Sample floor and cap</dt>
          <dd>
            An account needs at least 5 mature posts in the grading window. The default window is 7 days.
            If a category has fewer than 5 weekly qualifiers, grading falls back to a 30-day rolling window.
            Each window is capped at the 50 most recent posts so high-volume accounts cannot dilute or game the sample.
          </dd>
        </div>
        <div>
          <dt>Seasonal sports rule</dt>
          <dd>Only currently in-season sports teams are tracked and ranked. Out-of-season leagues are not tracked.</dd>
        </div>
        <div>
          <dt>Non-partisan parity</dt>
          <dd>
            Politicians and Media &amp; Pundits rosters enforce exact 50/50 ideological parity, with identical math applied to every account.
          </dd>
        </div>
      </dl>

      <h2 className="display-font methodology-h2">2. The 6 Grading Pillars (What Constitutes a Grade)</h2>
      <p className="methodology-copy">
        A grade is the combination of six quantitative pillars. Each pillar is scored on its own, then blended with the weights for that Position Group.
      </p>
      <div className="methodology-pillars">
        {PILLARS.map((pillar) => (
          <article className="metric-tile" key={pillar.name}>
            <div className="metric-label">{pillar.name}</div>
            <p>{pillar.body}</p>
          </article>
        ))}
      </div>

      <h2 className="display-font methodology-h2">3. How the 0–100 Score Is Computed (Why They Get Their Grade)</h2>
      <dl className="methodology-list">
        <div>
          <dt>Position-relative scoring</dt>
          <dd>Every account is graded against peers in its own Position Group, never against a one-size-fits-all global curve.</dd>
        </div>
        <div>
          <dt>65.0 = position average</dt>
          <dd>
            Each metric is normalized against the position group’s median and spread, then combined using the position-specific weights below.
            Small samples are shrunk toward 65.0 so a handful of posts cannot create fluke extremes.
          </dd>
        </div>
      </dl>

      <p className="methodology-copy">Position-specific weights for the v1.2-locked grading engine</p>
      <div className="methodology-table-wrap">
        <table className="methodology-table">
          <thead>
            <tr>
              <th scope="col">Position Group</th>
              <th scope="col">Engagement Rate</th>
              <th scope="col">Reach Punch</th>
              <th scope="col">Approval</th>
              <th scope="col">Ratio Record</th>
              <th scope="col">Consistency</th>
              <th scope="col">Depth</th>
            </tr>
          </thead>
          <tbody>
            {WEIGHTS.map((row) => (
              <tr key={row[0]}>
                <th scope="row">{row[0]}</th>
                {row.slice(1).map((cell, idx) => (
                  <td key={idx} className="tabular">{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="display-font methodology-h3">Grade tiers</h3>
      <div className="metrics-grid metrics-grid-3">
        {TIERS.map(([name, range, bg, fg]) => (
          <div className="metric-tile" key={name} style={{ borderLeft: `4px solid ${bg}` }}>
            <div className="metric-label" style={{ color: bg }}>{name}</div>
            <div className="metric-val tabular">{range}</div>
          </div>
        ))}
      </div>

      <h2 className="display-font methodology-h2" id="opt-out">Opt out</h2>
      <p className="methodology-copy">
        Account owners can request removal from XFocus tracking and on-demand Lite Grades. Use the opt-out request on this site, or contact @XFocusHQ.
      </p>
    </section>
  );
}
