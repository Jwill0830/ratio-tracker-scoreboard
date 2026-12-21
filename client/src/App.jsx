import { useEffect, useMemo, useState } from "react";
import RatioCard from "./RatioCard.jsx";
import {
  CATEGORIES,
  SORTS,
  formatCount,
  formatRatio,
  formatUpdated,
  matchesQuery,
  sortPosts,
} from "./format.js";

const POLL_MS = 30000;

export default function App() {
  const [board, setBoard] = useState(null);
  const [error, setError] = useState("");
  const [category, setCategory] = useState("All");
  const [sortId, setSortId] = useState("ratio");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch("/api/ratios", { cache: "no-store" });
        if (!response.ok) throw new Error(`Scoreboard request failed (${response.status})`);
        const data = await response.json();
        if (!cancelled) {
          setBoard(data);
          setError("");
        }
      } catch (err) {
        if (!cancelled) setError(err.message || "Could not load the scoreboard");
      }
    }

    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const visible = useMemo(() => {
    const posts = board?.ratios || [];
    return sortPosts(
      posts.filter((post) => {
        const categoryOk = category === "All" || post.category === category;
        return categoryOk && matchesQuery(post, query);
      }),
      sortId,
    );
  }, [board, category, query, sortId]);

  const meta = board?.meta;

  return (
    <div className="page">
      <div className="glow glow-pink" aria-hidden="true" />
      <div className="glow glow-blue" aria-hidden="true" />

      <header className="site-header">
        <div className="brand-row">
          <div className="brand">
            <div className="r-mark" aria-hidden="true">
              R
            </div>
            <div>
              <p className="wordmark">Ratio Tracker</p>
              <p className="tagline">The numbers X doesn't show on your feed.</p>
            </div>
          </div>
          <a
            className="follow-btn"
            href="https://x.com/Ratio_Tracker"
            target="_blank"
            rel="noreferrer"
          >
            Follow @Ratio_Tracker
          </a>
        </div>

        <div className="status-bar" aria-live="polite">
          <StatusItem label="Tracked ratios" value={meta ? formatCount(meta.total_tracked) : "—"} />
          <StatusItem
            label="Highest current ratio"
            value={
              meta?.highest_ratio
                ? `${formatRatio(meta.highest_ratio.ratio)} · @${meta.highest_ratio.handle}`
                : "—"
            }
          />
          <StatusItem label="Last updated" value={formatUpdated(meta?.last_updated)} />
        </div>
      </header>

      <section className="controls" aria-label="Scoreboard filters">
        <div className="pill-row" role="tablist" aria-label="Category">
          {CATEGORIES.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={category === item}
              className={category === item ? "pill active" : "pill"}
              onClick={() => setCategory(item)}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="control-row">
          <label className="search-box">
            <span className="sr-only">Search by handle, author, or topic</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search handle, author, or topic"
            />
          </label>
          <label className="sort-box">
            <span>Sort</span>
            <select value={sortId} onChange={(event) => setSortId(event.target.value)}>
              {SORTS.map((sort) => (
                <option key={sort.id} value={sort.id}>
                  {sort.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <main className="board">
        {error ? <p className="banner error">{error}</p> : null}
        {!board && !error ? <p className="banner">Loading live ratios…</p> : null}
        {board && visible.length === 0 ? (
          <p className="banner">No tracked posts match that filter.</p>
        ) : null}
        {visible.map((post, index) => (
          <RatioCard key={post.id} post={post} rank={index + 1} />
        ))}
      </main>

      <footer className="site-footer">
        <span>Live counts from X · Ratio = replies ÷ likes</span>
        <span>Public scoreboard · updates every 30 seconds</span>
      </footer>
    </div>
  );
}

function StatusItem({ label, value }) {
  return (
    <div className="status-item">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
