import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { listRatios, openDatabase, seedIfEmpty, upsertPost } from "./db.js";
import { parseIncomingPayload } from "./ratios.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const PORT = Number(process.env.PORT || 3000);

loadEnvFile(path.join(ROOT, ".env"));

const db = openDatabase();
const seeded = seedIfEmpty(db);
if (seeded) {
  console.log("Seeded Ratio Tracker with the Dec 18–20 launch set.");
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "ratio-tracker" });
});

app.get("/api/ratios", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(listRatios(db));
});

app.get("/api/ratios/:id", (req, res) => {
  const payload = listRatios(db);
  const post = payload.ratios.find((item) => item.id === req.params.id);
  if (!post) {
    res.status(404).json({ error: "Post not found" });
    return;
  }
  res.json({ meta: payload.meta, ratio: post });
});

app.post("/api/ratios", (req, res) => {
  const expected = process.env.ADMIN_API_KEY || "";
  if (!expected) {
    res.status(503).json({ error: "ADMIN_API_KEY is not configured" });
    return;
  }
  if (!authorized(req, expected)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const posts = parseIncomingPayload(req.body);
    if (posts.length === 0) {
      res.status(400).json({ error: "No posts provided" });
      return;
    }
    if (posts.length > 100) {
      res.status(400).json({ error: "A maximum of 100 posts can be upserted at once" });
      return;
    }

    const results = [];
    db.exec("BEGIN");
    try {
      for (const post of posts) results.push(upsertPost(db, post));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    res.json({
      ok: true,
      upserted: results.length,
      results,
      board: listRatios(db).meta,
    });
  } catch (error) {
    res.status(400).json({ error: error.message || "Invalid payload" });
  }
});

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { index: false, maxAge: "1h" }));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(DIST, "index.html"));
  });
}

app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res
    .status(503)
    .type("text")
    .send("Ratio Tracker UI is not built yet. Run npm run build, then npm start.");
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Ratio Tracker listening on http://127.0.0.1:${PORT}`);
});

function authorized(req, expected) {
  const header = req.get("authorization") || "";
  const bearer = header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim()
    : "";
  const alt = (req.get("x-admin-api-key") || "").trim();
  const provided = bearer || alt;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
