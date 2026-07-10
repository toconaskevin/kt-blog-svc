import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import pkg from "pg";

dotenv.config();

const { Pool } = pkg;

const app = express();
app.use(cors());
app.use(express.json());

const port = process.env.PORT || 4003;

/** Prefer DATABASE_URL for local dev; on Cloud Run use same vars as the sidecar + Secret Manager for password. */
function poolConfig() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (connectionString) {
    return { connectionString };
  }
  const user = process.env.POSTGRES_USER?.trim();
  const password = process.env.POSTGRES_PASSWORD;
  const database =
    process.env.POSTGRES_DB?.trim() || process.env.PGDATABASE?.trim();
  const host = process.env.POSTGRES_HOST?.trim() || "127.0.0.1";
  const portPg = parseInt(process.env.POSTGRES_PORT || "5432", 10);
  if (!user || !database || password === undefined || password === null) {
    console.error(
      "Set DATABASE_URL, or POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB (optional POSTGRES_HOST, POSTGRES_PORT) for the sidecar Postgres."
    );
    process.exit(1);
  }
  return { user, password, database, host, port: portPg };
}

const pool = new Pool(poolConfig());

function encodeCursor(publishedAt, id) {
  return Buffer.from(
    JSON.stringify({ published_at: publishedAt, id }),
    "utf8"
  ).toString("base64url");
}

function decodeCursor(cursor) {
  try {
    const raw = Buffer.from(String(cursor), "base64url").toString("utf8");
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.id !== "string" ||
      typeof parsed.published_at !== "string"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "blog-service" });
});

app.get("/posts", async (req, res) => {
  try {
    const limitParam = req.query.limit;
    const limitRaw =
      typeof limitParam === "string" ? Number(limitParam) : 10;
    const limit = Number.isFinite(limitRaw)
      ? Math.max(1, Math.min(50, limitRaw))
      : 10;

    const tag =
      typeof req.query.tag === "string" && req.query.tag.trim()
        ? req.query.tag.trim()
        : null;

    const cursorParam =
      typeof req.query.cursor === "string" ? req.query.cursor : null;
    const cursor = cursorParam ? decodeCursor(cursorParam) : null;
    if (cursorParam && !cursor) {
      return res.status(400).json({ error: "Invalid cursor" });
    }

    const params = [];
    const where = [];

    if (tag) {
      params.push(tag);
      where.push(`$${params.length} = ANY(tags)`);
    }

    if (cursor) {
      params.push(cursor.published_at);
      params.push(cursor.id);
      where.push(
        `(published_at, id) < ($${params.length - 1}::timestamptz, $${params.length})`
      );
    }

    params.push(limit + 1);
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const result = await pool.query(
      `SELECT id, title, slug, excerpt, cover_image_url, tags, published_at
       FROM posts
       ${whereSql}
       ORDER BY published_at DESC, id DESC
       LIMIT $${params.length}`,
      params
    );

    const rows = result.rows;
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    const next_cursor =
      hasMore && last
        ? encodeCursor(
            last.published_at instanceof Date
              ? last.published_at.toISOString()
              : String(last.published_at),
            last.id
          )
        : null;

    res.json({ items, next_cursor });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.get("/posts/:idOrSlug", async (req, res) => {
  try {
    const { idOrSlug } = req.params;
    const result = await pool.query(
      `SELECT id, title, slug, excerpt, content, cover_image_url, tags, published_at
       FROM posts
       WHERE id = $1 OR slug = $1
       LIMIT 1`,
      [idOrSlug]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Post not found" });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.listen(port, "0.0.0.0", () => {
  console.log(`blog-service listening on port ${port}`);
});
