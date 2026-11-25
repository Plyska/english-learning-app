import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import type { SongAnalysisRequest } from "@english/contracts";
import { AnalysisError, analyzeSong } from "../song-analysis.js";

const requestSchema = z.strictObject({
  lyrics: z
    .string()
    .min(1)
    .max(20000)
    .refine((value) => !!value.trim()),
  mode: z.enum(["standard", "deep"]).default("standard"),
}) satisfies z.ZodType<SongAnalysisRequest>;

// Process-local safeguards for the single-owner local deployment.
export function createSongAnalysisRouter(
  options: {
    analyze?: typeof analyzeSong;
    hasKey?: () => boolean;
    maxRequests?: number;
    windowMs?: number;
    maxConcurrent?: number;
  } = {},
) {
  const router = Router();
  const analyze = options.analyze ?? analyzeSong;
  const hasKey = options.hasKey ?? (() => !!process.env.GEMINI_API_KEY);
  const maxRequests = options.maxRequests ?? 10;
  const windowMs = options.windowMs ?? 15 * 60_000;
  const maxConcurrent = options.maxConcurrent ?? 2;
  const starts: number[] = [];
  let active = 0;

  router.post("/", async (request, response) => {
    const origin = request.get("origin");
    const web = process.env.WEB_PORT || "5181",
      api = process.env.API_PORT || "3011";
    if (
      origin &&
      ![
        `http://127.0.0.1:${web}`,
        `http://localhost:${web}`,
        `http://127.0.0.1:${api}`,
        `http://localhost:${api}`,
      ].includes(origin)
    ) {
      response
        .status(403)
        .json({ error: "Недозволене джерело запиту.", code: "forbidden" });
      return;
    }
    const parsed = requestSchema.safeParse(request.body);
    if (!parsed.success) {
      response
        .status(400)
        .json({
          error: "Перевір текст пісні (до 20 000 символів) і режим аналізу.",
          code: "invalid_request",
        });
      return;
    }
    if (!hasKey()) {
      response
        .status(503)
        .json({
          error: "На сервері не налаштовано GEMINI_API_KEY.",
          code: "unconfigured",
        });
      return;
    }
    const now = Date.now();
    while (starts.length && starts[0]! <= now - windowMs) starts.shift();
    if (starts.length >= maxRequests) {
      response.set(
        "Retry-After",
        String(Math.max(1, Math.ceil((starts[0]! + windowMs - now) / 1000))),
      );
      response
        .status(429)
        .json({
          error: "Забагато запитів на аналіз. Спробуй пізніше.",
          code: "local_rate_limit",
        });
      return;
    }
    if (active >= maxConcurrent) {
      response.set("Retry-After", "5");
      response
        .status(429)
        .json({
          error: "Зачекай завершення поточного аналізу та спробуй знову.",
          code: "concurrency_limit",
        });
      return;
    }
    starts.push(now);
    active++;
    const requestId = randomUUID();
    const controller = new AbortController();
    const onClose = () => {
      if (!response.writableEnded) controller.abort();
    };
    response.once("close", onClose);
    let outcome = "ok";
    try {
      const result = await analyze(
        parsed.data.lyrics,
        parsed.data.mode,
        controller.signal,
      );
      if (!controller.signal.aborted) response.json(result);
    } catch (error) {
      const failure =
        error instanceof AnalysisError ? error : new AnalysisError("provider");
      outcome = failure.code;
      if (!controller.signal.aborted && !response.headersSent) {
        if (failure.retryAfterSeconds !== undefined)
          response.set("Retry-After", String(failure.retryAfterSeconds));
        const status =
          failure.code === "rate_limited"
            ? 429
            : failure.code === "timeout"
              ? 504
              : 502;
        const message =
          failure.code === "rate_limited"
            ? "Досягнуто ліміту Gemini. Спробуй пізніше."
            : failure.code === "timeout"
              ? "Аналіз триває надто довго. Спробуй ще раз."
              : "Не вдалося отримати коректний аналіз від Gemini. Перевір доступ до моделі та спробуй ще раз.";
        response.status(status).json({ error: message, code: failure.code });
      }
    } finally {
      active--;
      response.removeListener("close", onClose);
      console.info("song_analysis", {
        requestId,
        mode: parsed.data.mode,
        outcome,
        durationMs: Date.now() - now,
      });
    }
  });
  return router;
}
