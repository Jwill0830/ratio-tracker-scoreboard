import { useState } from "react";
import HistoryChart from "./HistoryChart.jsx";
import {
  formatCount,
  formatDelta,
  formatPosted,
  formatRatio,
  initials,
} from "./format.js";

export default function RatioCard({ post, rank }) {
  const [open, setOpen] = useState(false);
  const delta = formatDelta(post.ratio_delta);
  const pushback = post.replies + post.quotes;
  const scale = Math.max(pushback, post.likes, 1);
  const pushbackWidth = `${(pushback / scale) * 100}%`;
  const likesWidth = `${(post.likes / scale) * 100}%`;
  const repliesShare = pushback ? (post.replies / pushback) * 100 : 0;
  const quotesShare = pushback ? (post.quotes / pushback) * 100 : 0;
  const hasHistory = post.snapshots?.length > 1;

  return (
    <article className="ratio-card">
      <div className="card-topline">
        <div className="card-identity">
          <span className="rank-badge">#{rank}</span>
          <span className="category-pill">{post.category}</span>
        </div>
        <time dateTime={post.posted_at}>{formatPosted(post.posted_at)}</time>
      </div>

      <div className="card-grid">
        <div className="card-copy">
          <div className="author-row">
            <div className="avatar" aria-hidden="true">
              {initials(post.author_name)}
            </div>
            <div>
              <h2>{post.author_name}</h2>
              <p>@{post.handle}</p>
            </div>
          </div>

          <blockquote>
            <p>“{post.excerpt}”</p>
          </blockquote>
          {post.context ? <p className="context-note">{post.context}</p> : null}

          <div className="ratio-headline">
            <div className="ratio-number">
              {formatRatio(post.ratio).replace("×", "")}
              <span>×</span>
            </div>
            <div className="ratio-meta">
              <p>Replies-to-likes</p>
              <small>{formatRatio(post.pushback_ratio)} counting replies + quotes</small>
              {delta ? (
                <span className={`delta-badge ${post.ratio_delta > 0 ? "up" : "down"}`}>
                  {delta} since last snapshot
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="card-metrics">
          <p className="section-kicker">Pushback vs. approval</p>

          <div className="bar-block">
            <div className="bar-label">
              <span>Replies + Quotes</span>
              <strong className="pink">{formatCount(pushback)}</strong>
            </div>
            <div className="bar-track">
              <div className="bar-fill pushback" style={{ width: pushbackWidth }}>
                <span className="seg replies" style={{ width: `${repliesShare}%` }} />
                <span className="seg quotes" style={{ width: `${quotesShare}%` }} />
              </div>
            </div>
          </div>

          <div className="bar-block">
            <div className="bar-label">
              <span>Likes</span>
              <strong className="blue">{formatCount(post.likes)}</strong>
            </div>
            <div className="bar-track">
              <div className="bar-fill likes" style={{ width: likesWidth }} />
            </div>
          </div>

          <div className="legend">
            <span>
              <i className="dot replies" /> Replies {formatCount(post.replies)}
            </span>
            <span>
              <i className="dot quotes" /> Quotes {formatCount(post.quotes)}
            </span>
            <span>
              <i className="dot likes" /> Likes {formatCount(post.likes)}
            </span>
          </div>

          <div className="stat-grid">
            <Stat label="Replies" value={post.replies} tone="pink" />
            <Stat label="Likes" value={post.likes} tone="blue" />
            <Stat label="Quotes" value={post.quotes} />
            <Stat label="Reposts" value={post.reposts} />
            <Stat label="Bookmarks" value={post.bookmarks} />
            <Stat label="Views" value={post.views} />
          </div>
        </div>
      </div>

      <div className="card-actions">
        <a className="view-x" href={post.url} target="_blank" rel="noreferrer">
          View on X ↗
        </a>
        {hasHistory ? (
          <button type="button" className="history-toggle" onClick={() => setOpen((value) => !value)}>
            {open ? "Hide snapshot history" : "Snapshot history"}
          </button>
        ) : null}
        <span className="card-url">{post.url.replace("https://", "")}</span>
      </div>

      {open && hasHistory ? (
        <div className="history-panel">
          <div className="history-head">
            <h3>Ratio across snapshots</h3>
            <p>Replies ÷ likes at each stored capture.</p>
          </div>
          <HistoryChart snapshots={post.snapshots} />
        </div>
      ) : null}
    </article>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="stat-tile">
      <span>{label}</span>
      <strong className={tone || ""}>{formatCount(value)}</strong>
    </div>
  );
}
