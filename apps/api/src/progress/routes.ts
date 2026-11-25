import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { z } from "zod";
import { getDatabasePool } from "../db/pool.js";
import { getProgress, setDailyGoal } from "./repository.js";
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
const query = z.strictObject({ timeZone });
const goal = z.strictObject({
  dailyGoal: z.number().int().min(1).max(500),
  theme: z.enum(["light", "dark"]),
  timeZone,
});
export const progressRouter = Router();
progressRouter.use((req, res, next) => {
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
progressRouter.get("/", async (req, res, next) => {
  const parsed = query.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Некоректна часова зона." });
    return;
  }
  try {
    res.json(await getProgress(db(), parsed.data.timeZone));
  } catch (e) {
    next(e);
  }
});
progressRouter.put("/goal", async (req, res, next) => {
  const parsed = goal.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Ціль має бути цілим числом від 1 до 500." });
    return;
  }
  try {
    await setDailyGoal(
      db(),
      parsed.data.dailyGoal,
      parsed.data.theme,
      parsed.data.timeZone,
    );
    res.json({ dailyGoal: parsed.data.dailyGoal });
  } catch (e) {
    next(e);
  }
});
progressRouter.use(
  (_error: unknown, _req: Request, res: Response, next: NextFunction) => {
    void next;
    res.status(503).json({
      error:
        "Не вдалося завантажити або зберегти прогрес. Перевір з’єднання з базою.",
    });
  },
);
