import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { listRatios, openDatabase, seedIfEmpty, upsertPost } from "./db.js";
import {
  formatRatio,
  parseIncomingPayload,
  pushbackToLikes,
  repliesToLikes,
} from "./ratios.js";

test("Platkin seed counts produce the approved 14.3× / 15.0× card ratios", () => {
  assert.equal(formatRatio(repliesToLikes(2628, 184)), "14.3×");
  assert.equal(formatRatio(pushbackToLikes(2628, 140, 184)), "15.0×");
});

test("payload parser accepts a scanner batch and rejects a bad category", () => {
  const posts = parseIncomingPayload({
    posts: [
      {
        id: "2134313935201243432",
        handle: "@mattplatkin",
        author_name: "Matt Platkin",
        category: "US Politics",
        excerpt: "Example",
        posted_at: "2026-12-19T15:44:30.000Z",
        metrics: {
          replies: 1,
          likes: 1,
          quotes: 0,
          reposts: 0,
          bookmarks: 0,
          views: 10,
        },
      },
    ],
  });
  assert.equal(posts[0].handle, "mattplatkin");

  assert.throws(
    () =>
      parseIncomingPayload({
        id: "2134313935201243432",
        handle: "abc",
        author_name: "A",
        category: "Nope",
        excerpt: "x",
        posted_at: "2026-12-19T00:00:00.000Z",
        metrics: {
          replies: 1,
          likes: 1,
          quotes: 0,
          reposts: 0,
          bookmarks: 0,
          views: 1,
        },
      }),
    /category/,
  );
});

test("sqlite store seeds five posts and appends a changed snapshot", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ratio-tracker-"));
  const db = openDatabase(path.join(dir, "test.db"));
  assert.equal(seedIfEmpty(db), true);
  assert.equal(seedIfEmpty(db), false);

  const board = listRatios(db);
  assert.equal(board.meta.total_tracked, 5);
  assert.equal(board.ratios.length, 5);

  const platkin = board.ratios.find((post) => post.id === "2134313935201243432");
  assert.equal(platkin.snapshots.length, 2);
  assert.ok(platkin.ratio_delta > 0);

  const result = upsertPost(db, {
    id: platkin.id,
    handle: platkin.handle,
    author_name: platkin.author_name,
    category: platkin.category,
    excerpt: platkin.excerpt,
    context: platkin.context,
    posted_at: platkin.posted_at,
    url: platkin.url,
    metrics: {
      replies: platkin.replies,
      likes: platkin.likes,
      quotes: platkin.quotes,
      reposts: platkin.reposts,
      bookmarks: platkin.bookmarks,
      views: platkin.views,
    },
  });
  assert.equal(result.snapshot_appended, false);

  const again = upsertPost(db, parseIncomingPayload({
    id: platkin.id,
    handle: platkin.handle,
    author_name: platkin.author_name,
    category: platkin.category,
    excerpt: platkin.excerpt,
    context: platkin.context,
    posted_at: platkin.posted_at,
    url: platkin.url,
    metrics: {
      replies: platkin.replies + 1,
      likes: platkin.likes,
      quotes: platkin.quotes,
      reposts: platkin.reposts,
      bookmarks: platkin.bookmarks,
      views: platkin.views,
    },
  })[0]);
  assert.equal(again.snapshot_appended, true);

  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
