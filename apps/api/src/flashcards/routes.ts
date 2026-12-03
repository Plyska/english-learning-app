import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import {
  StudyError,
  activeSession,
  answer,
  abandon,
  createSession,
  changeDirection,
  checkWritten,
  getSession,
  nextRound,
} from "./repository.js";
const uuid = z.uuid();
const direction = z.enum(["en-to-uk", "uk-to-en"]);
const timeZone = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  });
const createSchema = z
  .strictObject({
    id: uuid,
    collectionId: uuid,
    direction,
    mode: z.enum(["cards", "written"]).default("cards"),
    scope: z.enum(["all", "due"]).default("all"),
    cardIds: z
      .array(uuid)
      .min(1)
      .max(50)
      .refine((ids) => new Set(ids).size === ids.length)
      .optional(),
  })
  .refine((input) => !input.cardIds || input.scope === "all");
const answerSchema = z.strictObject({
  cardId: uuid,
  round: z.number().int().positive(),
  result: z.enum(["known", "unknown"]),
  responseId: uuid,
  timeZone,
  direction,
});
const roundSchema = z.strictObject({ round: z.number().int().positive() });
const writtenText = z.string().trim().min(1).max(1000);
const checkSchema = z.strictObject({
  cardId: uuid,
  round: z.number().int().positive(),
  direction,
  answerText: writtenText,
});
const writtenAnswerSchema = checkSchema.extend({
  responseId: uuid,
  timeZone,
  overrideCorrect: z.boolean(),
  saveAlternative: z.boolean(),
});
const directionSchema = z.strictObject({
  direction,
  expectedDirection: direction,
  directionMode: z.enum(["single", "mixed"]).default("single"),
  expectedMode: z.enum(["single", "mixed"]).default("single"),
});
export const flashcardsRouter = Router();
flashcardsRouter.use((req, res, next) => {
  if (req.method === "GET") return next();
  const origin = req.get("origin");
  const web = process.env.WEB_PORT || "5181";
  const api = process.env.API_PORT || "3011";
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
function bad(res: Response) {
  res.status(400).json({ error: "Некоректний запит." });
}
flashcardsRouter.get("/active", async (req, res, next) => {
  const id = uuid.safeParse(req.query.collectionId);
  if (!id.success) return bad(res);
  try {
    res.json({ session: await activeSession(db(), id.data) });
  } catch (e) {
    next(e);
  }
});
flashcardsRouter.post("/", async (req, res, next) => {
  const data = createSchema.safeParse(req.body);
  if (!data.success) return bad(res);
  try {
    res.json({
      session: await createSession(
        db(),
        data.data.id,
        data.data.collectionId,
        data.data.direction,
        data.data.mode,
        data.data.scope,
        data.data.cardIds,
      ),
    });
  } catch (e) {
    next(e);
  }
});
flashcardsRouter.get("/:id", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return bad(res);
  try {
    const session = await getSession(db(), id.data);
    if (!session) throw new StudyError("missing");
    res.json({ session });
  } catch (e) {
    next(e);
  }
});
flashcardsRouter.post("/:id/answer", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  const data = answerSchema.safeParse(req.body);
  if (!id.success || !data.success) return bad(res);
  try {
    res.json({
      session: await answer(db(), id.data, { ...data.data, kind: "cards" }),
    });
  } catch (e) {
    next(e);
  }
});
flashcardsRouter.post("/:id/check", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  const data = checkSchema.safeParse(req.body);
  if (!id.success || !data.success) return bad(res);
  try {
    res.json(await checkWritten(db(), id.data, data.data));
  } catch (e) {
    next(e);
  }
});
flashcardsRouter.post("/:id/written-answer", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  const data = writtenAnswerSchema.safeParse(req.body);
  if (!id.success || !data.success) return bad(res);
  try {
    res.json({
      session: await answer(db(), id.data, { ...data.data, kind: "written" }),
    });
  } catch (e) {
    next(e);
  }
});
flashcardsRouter.post("/:id/next-round", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  const data = roundSchema.safeParse(req.body);
  if (!id.success || !data.success) return bad(res);
  try {
    res.json({ session: await nextRound(db(), id.data, data.data.round) });
  } catch (e) {
    next(e);
  }
});
flashcardsRouter.post("/:id/direction", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  const data = directionSchema.safeParse(req.body);
  if (!id.success || !data.success) return bad(res);
  try {
    res.json({
      session: await changeDirection(
        db(),
        id.data,
        data.data.direction,
        data.data.expectedDirection,
        data.data.directionMode,
        data.data.expectedMode,
      ),
    });
  } catch (e) {
    next(e);
  }
});
flashcardsRouter.post("/:id/finish", async (req, res, next) => {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) return bad(res);
  try {
    res.json({ session: await abandon(db(), id.data) });
  } catch (e) {
    next(e);
  }
});
flashcardsRouter.use(
  (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    void next;
    if (error instanceof StudyError) {
      const messages = {
        missing: "Сесію або колекцію не знайдено.",
        conflict: "Сесія змінилася. Онови сторінку й продовж навчання.",
        empty: "Додай картки до колекції, щоб розпочати навчання.",
        direction: "Цей напрямок навчання вимкнено в колекції.",
        nothing_due: "Зараз немає карток для повторення в цьому напрямку.",
        invalid_mode: "Ця дія недоступна в поточному режимі.",
        alternatives_full:
          "Досягнуто ліміту альтернативних відповідей для картки.",
        active: "У цій колекції вже є незавершена сесія.",
      };
      res
        .status(error.code === "missing" ? 404 : 409)
        .json({ error: messages[error.code], code: error.code });
      return;
    }
    res
      .status(503)
      .json({ error: "Не вдалося зберегти навчання. Спробуй ще раз." });
  },
);
