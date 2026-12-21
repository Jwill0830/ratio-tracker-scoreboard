export const CATEGORIES = [
  "All",
  "US Politics",
  "Tech & Business",
  "Sports & Entertainment",
  "Trending",
];

export const SORTS = [
  { id: "ratio", label: "Worst Ratio (Replies ÷ Likes)" },
  { id: "pushback", label: "Total Pushback (Replies + Quotes)" },
  { id: "views", label: "Most Views" },
  { id: "newest", label: "Newest" },
];

export function formatCount(value) {
  return Number(value || 0).toLocaleString("en-US");
}

export function formatRatio(value) {
  if (value == null) return "∞";
  return `${Number(value).toFixed(1)}×`;
}

export function formatDelta(value) {
  if (value == null || Math.abs(value) < 0.005) return null;
  const sign = value > 0 ? "+" : "";
  const digits = Math.abs(value) < 0.1 ? 2 : 1;
  return `${sign}${value.toFixed(digits)}×`;
}

export function formatPosted(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

export function formatUpdated(iso) {
  if (!iso) return "Waiting for first snapshot";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Waiting for first snapshot";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

export function initials(name) {
  return String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

export function matchesQuery(post, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    post.author_name,
    post.handle,
    `@${post.handle}`,
    post.category,
    post.excerpt,
    post.context,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

export function sortPosts(posts, sortId) {
  const copy = [...posts];
  copy.sort((a, b) => {
    if (sortId === "pushback") return b.pushback - a.pushback;
    if (sortId === "views") return b.views - a.views;
    if (sortId === "newest") return new Date(b.posted_at) - new Date(a.posted_at);
    const ar = a.ratio == null ? Number.POSITIVE_INFINITY : a.ratio;
    const br = b.ratio == null ? Number.POSITIVE_INFINITY : b.ratio;
    return br - ar;
  });
  return copy;
}
