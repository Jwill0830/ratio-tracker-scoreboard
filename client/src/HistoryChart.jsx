import { formatCount, formatRatio } from "./format.js";

export default function HistoryChart({ snapshots }) {
  if (!snapshots || snapshots.length < 2) return null;

  const width = 640;
  const height = 220;
  const pad = { top: 22, right: 18, bottom: 42, left: 52 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const ratios = snapshots.map((snap) => (snap.ratio == null ? 0 : snap.ratio));
  const min = Math.min(...ratios);
  const max = Math.max(...ratios);
  const span = Math.max(max - min, 0.4);
  const yMin = Math.max(0, min - span * 0.2);
  const yMax = max + span * 0.2;

  const points = snapshots.map((snap, index) => {
    const x =
      pad.left + (snapshots.length === 1 ? innerW / 2 : (index / (snapshots.length - 1)) * innerW);
    const ratio = snap.ratio == null ? yMax : snap.ratio;
    const y = pad.top + (1 - (ratio - yMin) / (yMax - yMin)) * innerH;
    return { x, y, snap };
  });

  const line = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`).join(" ");
  const area = `${line} L${points[points.length - 1].x},${pad.top + innerH} L${points[0].x},${pad.top + innerH} Z`;

  return (
    <div className="history-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Replies-to-likes ratio over snapshots">
        <defs>
          <linearGradient id="ratioFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#f91880" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#f91880" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((tick) => {
          const y = pad.top + tick * innerH;
          const value = yMax - tick * (yMax - yMin);
          return (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} className="chart-grid" />
              <text x={pad.left - 8} y={y + 4} className="chart-axis" textAnchor="end">
                {value.toFixed(1)}
              </text>
            </g>
          );
        })}
        <path d={area} fill="url(#ratioFill)" />
        <path d={line} className="chart-line" />
        {points.map((point) => (
          <circle key={point.snap.captured_at} cx={point.x} cy={point.y} r="4.5" className="chart-dot" />
        ))}
        <text x={pad.left} y={height - 10} className="chart-axis">
          {shortTime(snapshots[0].captured_at)}
        </text>
        <text x={width - pad.right} y={height - 10} className="chart-axis" textAnchor="end">
          {shortTime(snapshots[snapshots.length - 1].captured_at)}
        </text>
      </svg>
      <ol className="history-list">
        {snapshots
          .slice()
          .reverse()
          .map((snap) => (
            <li key={snap.captured_at}>
              <span>{shortTime(snap.captured_at)}</span>
              <strong>{formatRatio(snap.ratio)}</strong>
              <em>
                {formatCount(snap.replies)} replies · {formatCount(snap.likes)} likes ·{" "}
                {formatCount(snap.views)} views
              </em>
            </li>
          ))}
      </ol>
    </div>
  );
}

function shortTime(iso) {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(date);
}
