export const CATEGORIES = [
  "US Politics",
  "Tech & Business",
  "Sports & Entertainment",
  "Trending",
];

export const METRIC_KEYS = [
  "replies",
  "likes",
  "quotes",
  "reposts",
  "bookmarks",
  "views",
];

export function repliesToLikes(replies, likes) {
  if (!likes) return replies > 0 ? null : 0;
  return replies / likes;
}

export function pushbackToLikes(replies, quotes, likes) {
  const pushback = replies + quotes;
  if (!likes) return pushback > 0 ? null : 0;
  return pushback / likes;
}

export function formatRatio(value) {
  if (value == null) return "∞";
  return `${value.toFixed(1)}×`;
}

export function normalizeHandle(handle) {
  return String(handle || "")
    .trim()
    .replace(/^@/, "");
}

export function postUrl(handle, id) {
  return `https://x.com/${normalizeHandle(handle)}/status/${id}`;
}

function asNonNegInt(value, field) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    throw new Error(`${field} must be a non-negative integer`);
  }
  return n;
}

function asIso(value, field) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${field} must be a valid timestamp`);
  }
  return date.toISOString();
}

export function parseIncomingPost(raw) {
  if (!raw || typeof raw !== "object") {
    throw new Error("Each post must be an object");
  }

  const id = String(raw.id || raw.post_id || "").trim();
  if (!/^\d{5,25}$/.test(id)) {
    throw new Error("id must be the numeric X status id");
  }

  const handle = normalizeHandle(raw.handle || raw.username);
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) {
    throw new Error(`Invalid handle for post ${id}`);
  }

  const authorName = String(
    raw.author_name || raw.authorName || raw.author || raw.name || "",
  ).trim();
  if (!authorName) throw new Error(`author_name is required for post ${id}`);

  const category = String(raw.category || "").trim();
  if (!CATEGORIES.includes(category)) {
    throw new Error(
      `category for post ${id} must be one of: ${CATEGORIES.join(", ")}`,
    );
  }

  const excerpt = String(raw.excerpt || raw.text || "").trim();
  if (!excerpt) throw new Error(`excerpt is required for post ${id}`);

  const context = String(raw.context || raw.context_note || "").trim();
  const postedAt = asIso(raw.posted_at || raw.postedAt || raw.created_at, "posted_at");
  const url = String(raw.url || postUrl(handle, id)).trim();
  if (!/^https:\/\/(x|twitter)\.com\//i.test(url)) {
    throw new Error(`url for post ${id} must be an x.com or twitter.com link`);
  }

  const metricsSource = raw.metrics && typeof raw.metrics === "object" ? raw.metrics : raw;
  const metrics = {};
  for (const key of METRIC_KEYS) {
    if (metricsSource[key] == null && metricsSource[`${key}_count`] == null) {
      throw new Error(`metrics.${key} is required for post ${id}`);
    }
    metrics[key] = asNonNegInt(
      metricsSource[key] ?? metricsSource[`${key}_count`],
      `metrics.${key}`,
    );
  }

  const capturedRaw = raw.captured_at || raw.capturedAt;
  const capturedAt = capturedRaw ? asIso(capturedRaw, "captured_at") : new Date().toISOString();

  return {
    id,
    handle,
    authorName,
    category,
    excerpt,
    context,
    postedAt,
    url,
    metrics,
    capturedAt,
  };
}

export function parseIncomingPayload(body) {
  if (Array.isArray(body)) return body.map(parseIncomingPost);
  if (body && Array.isArray(body.posts)) return body.posts.map(parseIncomingPost);
  if (body && (body.id || body.post_id)) return [parseIncomingPost(body)];
  throw new Error("Body must be a post object, an array of posts, or { posts: [...] }");
}

export function metricsEqual(a, b) {
  return METRIC_KEYS.every((key) => Number(a[key]) === Number(b[key]));
}

export function decorateSnapshot(snapshot) {
  const ratio = repliesToLikes(snapshot.replies, snapshot.likes);
  const pushbackRatio = pushbackToLikes(
    snapshot.replies,
    snapshot.quotes,
    snapshot.likes,
  );
  return {
    ...snapshot,
    pushback: snapshot.replies + snapshot.quotes,
    ratio,
    ratio_label: formatRatio(ratio),
    pushback_ratio: pushbackRatio,
    pushback_ratio_label: formatRatio(pushbackRatio),
  };
}
