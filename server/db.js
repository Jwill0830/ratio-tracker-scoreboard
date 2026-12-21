import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  decorateSnapshot,
  metricsEqual,
  parseIncomingPost,
} from "./ratios.js";
import { LIVE_SNAPSHOTS, SEED_POSTS } from "./seed.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

export function resolveDbPath() {
  if (process.env.DATABASE_PATH) return path.resolve(process.env.DATABASE_PATH);
  return path.join(ROOT, "data", "ratios.db");
}

export function openDatabase(dbPath = resolveDbPath()) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      handle TEXT NOT NULL,
      author_name TEXT NOT NULL,
      category TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      context TEXT NOT NULL DEFAULT '',
      posted_at TEXT NOT NULL,
      url TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      replies INTEGER NOT NULL,
      likes INTEGER NOT NULL,
      quotes INTEGER NOT NULL,
      reposts INTEGER NOT NULL,
      bookmarks INTEGER NOT NULL,
      views INTEGER NOT NULL,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_snapshots_post_time
      ON snapshots (post_id, captured_at, id);

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  return db;
}

function nowIso() {
  return new Date().toISOString();
}

function getMeta(db, key) {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key);
  return row ? row.value : null;
}

function setMeta(db, key, value) {
  db.prepare(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

function latestSnapshot(db, postId) {
  return db
    .prepare(
      `SELECT * FROM snapshots
       WHERE post_id = ?
       ORDER BY captured_at DESC, id DESC
       LIMIT 1`,
    )
    .get(postId);
}

export function upsertPost(db, input) {
  const post = parseIncomingPost(input);
  const existing = db.prepare("SELECT id FROM posts WHERE id = ?").get(post.id);
  const stamp = nowIso();

  if (existing) {
    db.prepare(
      `UPDATE posts SET
         handle = ?, author_name = ?, category = ?, excerpt = ?, context = ?,
         posted_at = ?, url = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      post.handle,
      post.authorName,
      post.category,
      post.excerpt,
      post.context,
      post.postedAt,
      post.url,
      stamp,
      post.id,
    );
  } else {
    db.prepare(
      `INSERT INTO posts (
         id, handle, author_name, category, excerpt, context, posted_at, url, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      post.id,
      post.handle,
      post.authorName,
      post.category,
      post.excerpt,
      post.context,
      post.postedAt,
      post.url,
      stamp,
      stamp,
    );
  }

  const latest = latestSnapshot(db, post.id);
  let appended = false;
  if (!latest || !metricsEqual(latest, post.metrics)) {
    db.prepare(
      `INSERT INTO snapshots (
         post_id, captured_at, replies, likes, quotes, reposts, bookmarks, views
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      post.id,
      post.capturedAt,
      post.metrics.replies,
      post.metrics.likes,
      post.metrics.quotes,
      post.metrics.reposts,
      post.metrics.bookmarks,
      post.metrics.views,
    );
    appended = true;
    db.prepare("UPDATE posts SET updated_at = ? WHERE id = ?").run(stamp, post.id);
  }

  setMeta(db, "last_updated", stamp);
  return { id: post.id, created: !existing, snapshot_appended: appended };
}

function snapshotRows(db, postId) {
  return db
    .prepare(
      `SELECT captured_at, replies, likes, quotes, reposts, bookmarks, views
       FROM snapshots
       WHERE post_id = ?
       ORDER BY captured_at ASC, id ASC`,
    )
    .all(postId)
    .map(decorateSnapshot);
}

export function listRatios(db) {
  const posts = db
    .prepare(
      `SELECT id, handle, author_name, category, excerpt, context, posted_at, url, updated_at
       FROM posts`,
    )
    .all();

  const ratios = posts.map((post) => {
    const snapshots = snapshotRows(db, post.id);
    const latest = snapshots[snapshots.length - 1] || null;
    const previous = snapshots.length > 1 ? snapshots[snapshots.length - 2] : null;
    const delta =
      latest && previous && latest.ratio != null && previous.ratio != null
        ? latest.ratio - previous.ratio
        : null;

    return {
      id: post.id,
      handle: post.handle,
      author_name: post.author_name,
      category: post.category,
      excerpt: post.excerpt,
      context: post.context,
      posted_at: post.posted_at,
      url: post.url,
      updated_at: post.updated_at,
      replies: latest?.replies ?? 0,
      likes: latest?.likes ?? 0,
      quotes: latest?.quotes ?? 0,
      reposts: latest?.reposts ?? 0,
      bookmarks: latest?.bookmarks ?? 0,
      views: latest?.views ?? 0,
      pushback: latest?.pushback ?? 0,
      ratio: latest?.ratio ?? 0,
      ratio_label: latest?.ratio_label ?? "0.0×",
      pushback_ratio: latest?.pushback_ratio ?? 0,
      pushback_ratio_label: latest?.pushback_ratio_label ?? "0.0×",
      ratio_delta: delta,
      snapshots,
    };
  });

  const ranked = [...ratios].sort((a, b) => {
    const ar = a.ratio == null ? Number.POSITIVE_INFINITY : a.ratio;
    const br = b.ratio == null ? Number.POSITIVE_INFINITY : b.ratio;
    return br - ar;
  });

  const highest = ranked[0] || null;
  const lastUpdated =
    getMeta(db, "last_updated") ||
    ratios.reduce((max, post) => (post.updated_at > max ? post.updated_at : max), "") ||
    null;

  return {
    meta: {
      total_tracked: ratios.length,
      highest_ratio: highest
        ? {
            id: highest.id,
            handle: highest.handle,
            author_name: highest.author_name,
            ratio: highest.ratio,
            ratio_label: highest.ratio_label,
          }
        : null,
      last_updated: lastUpdated,
      generated_at: nowIso(),
    },
    ratios,
  };
}

export function seedIfEmpty(db) {
  const count = db.prepare("SELECT COUNT(*) AS n FROM posts").get().n;
  if (count > 0) return false;

  const insertAll = () => {
    for (const post of SEED_POSTS) upsertPost(db, post);
    for (const snap of LIVE_SNAPSHOTS) {
      const seed = SEED_POSTS.find((post) => post.id === snap.id);
      upsertPost(db, { ...seed, metrics: snap.metrics, captured_at: snap.captured_at });
    }
  };

  db.exec("BEGIN");
  try {
    insertAll();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return true;
}
