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

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL,
});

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

app.listen(port, () => {
  console.log(`blog-service listening on port ${port}`);
});

