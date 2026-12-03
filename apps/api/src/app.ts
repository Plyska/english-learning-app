import express from "express";
import type { HealthResponse } from "@english/contracts";
import { createSongAnalysisRouter } from "./song-analysis/routes.js";
import { getDatabasePool } from "./db/pool.js";
import { collectionsRouter } from "./collections/routes.js";
import { progressRouter } from "./progress/routes.js";
import { flashcardsRouter } from "./flashcards/routes.js";
import { songLibraryRouter } from "./song-library/routes.js";
import { songsRouter } from "./songs/routes.js";
import { createSubtitleRouter } from "./subtitles/routes.js";

export const app = express();

app.disable("x-powered-by");
// Reject DNS-rebinding hostnames even when the server is bound to loopback.
app.use((request, response, next) => {
  const host = request.get("host") ?? "";
  if (!/^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(host)) {
    response.status(403).json({ error: "Недозволений хост." });
    return;
  }
  next();
});
app.use(express.json({ limit: "1mb" }));
app.get("/api/health", (_request, response) => {
  response.json({ status: "ok" } satisfies HealthResponse);
});
app.get("/api/health/database", async (_request, response) => {
  try {
    const pool = getDatabasePool();
    if (!pool) {
      response.status(503).json({ status: "unconfigured" });
      return;
    }
    await pool.query("SELECT 1");
    response.json({ status: "ok" });
  } catch {
    response.status(503).json({ status: "unavailable" });
  }
});
app.use("/api/song-analyses", createSongAnalysisRouter());
app.use("/api/songs", songsRouter);
app.use("/api/song-library", songLibraryRouter);
app.use("/api/collections", collectionsRouter);
app.use("/api/flashcard-sessions", flashcardsRouter);
app.use("/api/progress", progressRouter);
app.use("/api/subtitles", createSubtitleRouter());
app.use("/api", (_request, response) => {
  response.status(404).json({ error: "API route not found" });
});
