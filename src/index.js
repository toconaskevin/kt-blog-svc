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

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "blog-service" });
});

app.get("/posts", async (_req, res) => {
  try {
    const limitParam = _req.query.limit;
    const limit =
      typeof limitParam === "string" ? Math.max(1, Math.min(50, Number(limitParam))) : 50;
    const result = await pool.query(
      "SELECT id, title, slug, excerpt, published_at FROM posts ORDER BY published_at DESC LIMIT $1",
      [Number.isFinite(limit) ? limit : 50]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.listen(port, "0.0.0.0", () => {
  console.log(`blog-service listening on port ${port}`);
});

