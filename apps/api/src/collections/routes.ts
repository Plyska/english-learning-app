import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import {
  ConflictError,
  createCard,
  createCollection,
  createImportedCollection,
  deleteCard,
  deleteCollection,
  getCollection,
  importCards,
  listCollections,
  updateCard,
  updateCollection,
} from "./repository.js";

const collection = z.strictObject({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000),
  enabledDirections: z
    .array(z.enum(["en-to-uk", "uk-to-en"]))
    .min(1)
    .max(2)
    .refine((items) => new Set(items).size === items.length),
});
const text = z.string().trim().min(1).max(1000);
const card = z.strictObject({
  english: text,
  ukrainian: text,
  acceptedAnswers: z.strictObject({
    english: z.array(text).max(30),
    ukrainian: z.array(text).max(30),
  }),
  exampleEn: z.string().trim().max(2000),
  exampleUk: z.string().trim().max(2000),
  note: z.string().trim().max(4000),
  tags: z.array(z.string().trim().min(1).max(60)).max(30),
  partOfSpeech: z.enum(["noun", "adj", "verb", "phrase"]).nullable().optional(),
});
const collectionCreate = collection.extend({ id: z.uuid() });
const collectionUpdate = collection.extend({
  revision: z.number().int().positive(),
});
const cardCreate = card.extend({
  id: z.uuid(),
  allowDuplicate: z.boolean().default(false),
});
const cardUpdate = card.extend({
  revision: z.number().int().positive(),
  allowDuplicate: z.boolean().default(false),
});
const deleteQuery = z.strictObject({
  revision: z.coerce.number().int().positive(),
});
const searchQuery = z.strictObject({
  q: z.string().trim().max(160).default(""),
});
const id = z.uuid();

export const collectionsRouter = Router();

collectionsRouter.use((request, response, next) => {
  if (request.method === "GET") {
    next();
    return;
  }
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
  next();
});

function handleError(
  error: unknown,
  _request: Request,
  response: Response,
  _next: NextFunction,
) {
  void _next;
  if (error instanceof ConflictError) {
    const message =
      error.kind === "duplicate"
        ? "Така пара слів уже є в колекції."
        : error.kind === "stale"
          ? "Дані змінилися в іншій вкладці. Онови сторінку перед повторною спробою."
          : "Ідентифікатор уже використаний для інших даних.";
    response.status(409).json({ error: message, code: error.kind });
    return;
  }
  response.status(503).json({ error: "Не вдалося звернутися до бази даних." });
}
function db() {
  const pool = getDatabasePool();
  if (!pool) throw new Error("Database not configured");
  return pool;
}
function parseId(value: string | string[]) {
  return id.safeParse(value);
}
function bad(response: Response) {
  response.status(400).json({ error: "Перевір заповнення полів." });
}

collectionsRouter.get("/", async (request, response, next) => {
  const parsed = searchQuery.safeParse(request.query);
  if (!parsed.success) return bad(response);
  try {
    response.json({ collections: await listCollections(db(), parsed.data.q) });
  } catch (error) {
    next(error);
  }
});
collectionsRouter.post("/", async (request, response, next) => {
  const parsed = collectionCreate.safeParse(request.body);
  if (!parsed.success) return bad(response);
  const { id, ...input } = parsed.data;
  try {
    const result = await createCollection(db(), id, input);
    response.status(result.created ? 201 : 200).json(result);
  } catch (error) {
    next(error);
  }
});
collectionsRouter.get("/:id", async (request, response, next) => {
  const parsed = parseId(request.params.id);
  if (!parsed.success) return bad(response);
  try {
    const result = await getCollection(db(), parsed.data);
    if (!result) {
      response.status(404).json({ error: "Колекцію не знайдено." });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});
collectionsRouter.put("/:id", async (request, response, next) => {
  const parsed = parseId(request.params.id);
  const body = collectionUpdate.safeParse(request.body);
  if (!parsed.success || !body.success) return bad(response);
  const { revision, ...input } = body.data;
  try {
    const result = await updateCollection(db(), parsed.data, revision, input);
    if (!result) {
      response.status(404).json({ error: "Колекцію не знайдено." });
      return;
    }
    response.json({ collection: result });
  } catch (error) {
    next(error);
  }
});
collectionsRouter.delete("/:id", async (request, response, next) => {
  const parsed = parseId(request.params.id);
  const query = deleteQuery.safeParse(request.query);
  if (!parsed.success || !query.success) return bad(response);
  try {
    await deleteCollection(db(), parsed.data, query.data.revision);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});
const importBody = z.strictObject({
  cards: z
    .array(card.pick({ english: true, ukrainian: true }))
    .min(1)
    .max(1000),
});
const createImportBody = importBody.extend({
  id,
  title: collection.shape.title,
});
collectionsRouter.post("/import", async (req, res, next) => {
  const body = createImportBody.safeParse(req.body);
  if (!body.success) return bad(res);
  try {
    const { id, title, cards } = body.data;
    const result = await createImportedCollection(db(), id, title, cards);
    res.status(result.created ? 201 : 200).json(result);
  } catch (error) {
    next(error);
  }
});
collectionsRouter.post("/:id/cards/import", async (request, response, next) => {
  const collectionId = parseId(request.params.id);
  const body = importBody.safeParse(request.body);
  if (!collectionId.success || !body.success) return bad(response);
  try {
    const result = await importCards(db(), collectionId.data, body.data.cards);
    if (!result) {
      response.status(404).json({ error: "Колекцію не знайдено." });
      return;
    }
    response.json(result);
  } catch (error) {
    next(error);
  }
});
collectionsRouter.post("/:id/cards", async (request, response, next) => {
  const parsed = parseId(request.params.id);
  const body = cardCreate.safeParse(request.body);
  if (!parsed.success || !body.success) return bad(response);
  const { id, allowDuplicate, ...input } = body.data;
  try {
    const result = await createCard(
      db(),
      parsed.data,
      id,
      input,
      allowDuplicate,
    );
    if (!result) {
      response.status(404).json({ error: "Колекцію не знайдено." });
      return;
    }
    response.status(result.created ? 201 : 200).json(result);
  } catch (error) {
    next(error);
  }
});
collectionsRouter.put("/:id/cards/:cardId", async (request, response, next) => {
  const parsed = parseId(request.params.id);
  const cardId = parseId(request.params.cardId);
  const body = cardUpdate.safeParse(request.body);
  if (!parsed.success || !cardId.success || !body.success) return bad(response);
  const { revision, allowDuplicate, ...input } = body.data;
  try {
    const result = await updateCard(
      db(),
      parsed.data,
      cardId.data,
      revision,
      input,
      allowDuplicate,
    );
    if (!result) {
      response.status(404).json({ error: "Картку не знайдено." });
      return;
    }
    response.json({ card: result });
  } catch (error) {
    next(error);
  }
});
collectionsRouter.delete(
  "/:id/cards/:cardId",
  async (request, response, next) => {
    const parsed = parseId(request.params.id);
    const cardId = parseId(request.params.cardId);
    const query = deleteQuery.safeParse(request.query);
    if (!parsed.success || !cardId.success || !query.success)
      return bad(response);
    try {
      await deleteCard(db(), parsed.data, cardId.data, query.data.revision);
      response.status(204).end();
    } catch (error) {
      next(error);
    }
  },
);
collectionsRouter.use(handleError);
