import { Router } from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { analysisSchema } from "../song-analysis.js";
import { getLatestSong, getSong, saveSong } from "./repository.js";

const saveSchema = z
  .strictObject({
    requestId: z.uuid(),
    lyrics: z
      .string()
      .min(1)
      .max(20000)
      .refine((value) => value.trim().length > 0),
    result: z.strictObject({
      model: z.string().min(1),
      analysis: analysisSchema,
      rejectedQuotes: z.number().int().nonnegative(),
      promptVersion: z.string().min(1).optional(),
    }),
    mode: z.enum(["standard", "deep"]).optional(),
    legacy: z.boolean().optional(),
  })
  .superRefine((input, context) => {
    const items = [
      ...input.result.analysis.vocabulary,
      ...input.result.analysis.grammar,
      ...input.result.analysis.subtext,
    ];
    if (
      items.some((item) => !item.quote || !input.lyrics.includes(item.quote))
    ) {
      context.addIssue({
        code: "custom",
        message: "Фрагменти мають бути частиною тексту.",
      });
    }
    if (!input.legacy && !input.mode)
      context.addIssue({ code: "custom", message: "Вкажіть режим аналізу." });
  });

export const songsRouter = Router();

songsRouter.get("/latest", async (_request, response) => {
  try {
    const pool = getDatabasePool();
    if (!pool) {
      response.status(503).json({ error: "Базу даних не налаштовано." });
      return;
    }
    response.json({ song: await getLatestSong(pool) });
  } catch {
    response
      .status(503)
      .json({ error: "Не вдалося завантажити розбір із бази." });
  }
});

songsRouter.get("/:id", async (request, response) => {
  const parsedId = z.uuid().safeParse(request.params.id);
  if (!parsedId.success) {
    response.status(400).json({ error: "Некоректний ідентифікатор пісні." });
    return;
  }
  try {
    const pool = getDatabasePool();
    if (!pool) {
      response.status(503).json({ error: "Базу даних не налаштовано." });
      return;
    }
    const song = await getSong(pool, parsedId.data);
    if (!song) {
      response.status(404).json({ error: "Розбір не знайдено." });
      return;
    }
    response.json({ song });
  } catch {
    response
      .status(503)
      .json({ error: "Не вдалося завантажити розбір із бази." });
  }
});

songsRouter.post("/", async (request, response) => {
  const origin = request.get("origin");
  const webPort = process.env.WEB_PORT || "5181";
  const apiPort = process.env.API_PORT || "3011";
  if (
    origin &&
    ![
      `http://127.0.0.1:${webPort}`,
      `http://localhost:${webPort}`,
      `http://127.0.0.1:${apiPort}`,
      `http://localhost:${apiPort}`,
    ].includes(origin)
  ) {
    response.status(403).json({ error: "Недозволене джерело запиту." });
    return;
  }
  const parsed = saveSchema.safeParse(request.body);
  if (!parsed.success) {
    response
      .status(400)
      .json({ error: "Не вдалося перевірити розбір або його фрагменти." });
    return;
  }
  try {
    const pool = getDatabasePool();
    if (!pool) {
      response.status(503).json({ error: "Базу даних не налаштовано." });
      return;
    }
    const result = await saveSong(pool, parsed.data);
    if ("conflict" in result) {
      response
        .status(409)
        .json({
          error: "Цей ідентифікатор уже використано для іншого розбору.",
        });
      return;
    }
    response.status(result.imported ? 201 : 200).json(result);
  } catch {
    response.status(503).json({ error: "Не вдалося зберегти розбір у базі." });
  }
});
