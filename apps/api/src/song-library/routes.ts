import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { analysisSchema } from "../song-analysis.js";
import { batchSchema } from "../analysis-cards/schemas.js";
import {
  AnalysisCardsError,
  saveAnalysisCards,
} from "../analysis-cards/repository.js";
import {
  LibraryError,
  attachAnalysis,
  createLibrarySong,
  getLibraryAnalysis,
  getLibrarySong,
  listSongs,
  listLibraryAnalyses,
  updateLibrarySong,
} from "./repository.js";
const uuid = z.uuid();
function spotifyTrack(value: string) {
  try {
    const url = new URL(value);
    const match = url.pathname.match(
      /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?track\/([a-z0-9]{22})\/?$/i,
    );
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.hostname !== "open.spotify.com" ||
      url.port ||
      url.username ||
      url.password ||
      !match
    )
      return null;
    return `https://open.spotify.com/track/${match[1]}`;
  } catch {
    return null;
  }
}
const spotify = z
  .union([z.string().trim().max(2048), z.null()])
  .transform((value) => value || null)
  .refine((value) => value === null || spotifyTrack(value) !== null, {
    message: "Spotify track URL required",
  })
  .transform((value) => (value ? spotifyTrack(value) : null));
const fields = z.strictObject({
  title: z.string().trim().max(200),
  artist: z.string().trim().max(200),
  spotifyUrl: spotify,
  lyrics: z.string().max(20000),
});
const material = (value: { lyrics: string; spotifyUrl: string | null }) =>
  !!value.lyrics.trim() || !!value.spotifyUrl;
const createSchema = fields
  .extend({ id: uuid })
  .refine(material, { message: "Lyrics or Spotify link required" });
const updateSchema = fields
  .extend({ revision: z.number().int().positive() })
  .refine(material, { message: "Lyrics or Spotify link required" });
const analysisInput = z
  .strictObject({
    requestId: uuid,
    lyrics: z
      .string()
      .min(1)
      .max(20000)
      .refine((value) => !!value.trim()),
    lyricsHash: z.string().regex(/^[a-f0-9]{64}$/),
    mode: z.enum(["standard", "deep"]),
    result: z.strictObject({
      model: z.string().min(1),
      analysis: analysisSchema,
      rejectedQuotes: z.number().int().nonnegative(),
      promptVersion: z.string().min(1).optional(),
    }),
  })
  .superRefine((input, context) => {
    const items = [
      ...input.result.analysis.vocabulary,
      ...input.result.analysis.grammar,
      ...input.result.analysis.subtext,
    ];
    if (items.some((item) => !item.quote || !input.lyrics.includes(item.quote)))
      context.addIssue({
        code: "custom",
        message: "Quotes must occur in lyrics",
      });
  });
const search = z.strictObject({ q: z.string().trim().max(200).default("") });
export const songLibraryRouter = Router();
songLibraryRouter.use((req, res, next) => {
  if (req.method === "GET") return next();
  const origin = req.get("origin"),
    web = process.env.WEB_PORT || "5181",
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
    res.status(403).json({ error: "Недозволене джерело запиту." });
    return;
  }
  next();
});
function db() {
  const pool = getDatabasePool();
  if (!pool) throw new Error("Database not configured");
  return pool;
}
function invalid(res: Response, issues?: { path: PropertyKey[] }[]) {
  res.status(400).json({
    error: issues?.some((issue) => issue.path[0] === "spotifyUrl")
      ? "Вкажи коректне посилання на трек Spotify."
      : "Додай текст пісні або посилання на трек Spotify та перевір поля.",
  });
}
songLibraryRouter.get("/", async (req, res, next) => {
  const parsed = search.safeParse(req.query);
  if (!parsed.success) return invalid(res);
  try {
    res.json({ songs: await listSongs(db(), parsed.data.q) });
  } catch (e) {
    next(e);
  }
});
songLibraryRouter.post("/", async (req, res, next) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return invalid(res, parsed.error.issues);
  const { id, ...input } = parsed.data;
  try {
    const result = await createLibrarySong(db(), id, input);
    res.status(result.created ? 201 : 200).json(result);
  } catch (e) {
    next(e);
  }
});
songLibraryRouter.get("/:id", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return invalid(res);
  try {
    const song = await getLibrarySong(db(), id.data);
    if (!song) throw new LibraryError("missing");
    res.json({ song });
  } catch (e) {
    next(e);
  }
});
songLibraryRouter.put("/:id", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id),
    parsed = updateSchema.safeParse(req.body);
  if (!id.success || !parsed.success)
    return invalid(res, parsed.success ? undefined : parsed.error.issues);
  const { revision, ...input } = parsed.data;
  try {
    res.json({ song: await updateLibrarySong(db(), id.data, revision, input) });
  } catch (e) {
    next(e);
  }
});
songLibraryRouter.get("/:id/analyses", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return invalid(res);
  try {
    res.json({ analyses: await listLibraryAnalyses(db(), id.data) });
  } catch (e) {
    next(e);
  }
});
songLibraryRouter.get("/:id/analyses/latest", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return invalid(res);
  try {
    res.json({ analysis: await getLibraryAnalysis(db(), id.data) });
  } catch (e) {
    next(e);
  }
});
songLibraryRouter.get("/:id/analyses/:analysisId", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id),
    analysisId = uuid.safeParse(req.params.analysisId);
  if (!id.success || !analysisId.success) return invalid(res);
  try {
    res.json({
      analysis: await getLibraryAnalysis(db(), id.data, analysisId.data),
    });
  } catch (e) {
    next(e);
  }
});
songLibraryRouter.post("/:id/analyses", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id),
    parsed = analysisInput.safeParse(req.body);
  if (!id.success || !parsed.success) {
    res
      .status(400)
      .json({ error: "Не вдалося перевірити розбір або його фрагменти." });
    return;
  }
  try {
    const result = await attachAnalysis(db(), id.data, parsed.data);
    res.status(result.created ? 201 : 200).json(result);
  } catch (e) {
    next(e);
  }
});
songLibraryRouter.post(
  "/:id/analyses/:analysisId/card-batches",
  async (req, res, next) => {
    const songId = uuid.safeParse(req.params.id);
    const analysisId = uuid.safeParse(req.params.analysisId);
    const body = batchSchema.safeParse(req.body);
    if (!songId.success || !analysisId.success || !body.success) {
      res.status(400).json({ error: "Перевір поля карток і вибір колекції." });
      return;
    }
    try {
      const result = await saveAnalysisCards(
        db(),
        songId.data,
        analysisId.data,
        body.data,
      );
      res.status(result.replayed ? 200 : 201).json(result);
    } catch (error) {
      next(error);
    }
  },
);
songLibraryRouter.use(
  (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    void next;
    if (error instanceof AnalysisCardsError) {
      const messages = {
        missing: "Колекція, розбір або його початковий текст недоступні.",
        item: "Вибраний елемент не належить до цього розбору.",
        duplicate:
          "У колекції вже є цей вираз. Перевір дублікати й вибери дію.",
        stale: "Колекція або картка змінилася. Онови перевірку дублікатів.",
        request_conflict: "Цей запит уже зберіг інший набір карток.",
      };
      res
        .status(
          error.code === "missing" ? 404 : error.code === "item" ? 400 : 409,
        )
        .json({ error: messages[error.code], code: error.code });
      return;
    }
    if (error instanceof LibraryError) {
      const messages = {
        missing: "Пісню не знайдено.",
        stale: "Текст пісні змінився. Онови сторінку перед повторною спробою.",
        conflict:
          "Дані змінилися або цей ідентифікатор уже використано. Онови сторінку.",
        analysis_missing: "Розбір або його початковий текст недоступний.",
      };
      res
        .status(
          error.kind === "missing" || error.kind === "analysis_missing"
            ? 404
            : 409,
        )
        .json({ error: messages[error.kind], code: error.kind });
      return;
    }
    res.status(503).json({ error: "Не вдалося звернутися до бази даних." });
  },
);
