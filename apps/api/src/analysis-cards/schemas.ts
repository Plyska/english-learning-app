import { z } from "zod";
import type { AnalysisCardBatch } from "@english/contracts";

const draft = z
  .strictObject({
    itemId: z.string().regex(/^(vocabulary|grammar|subtext):\d{1,3}$/),
    english: z.string().trim().max(1000),
    ukrainian: z.string().trim().max(1000),
    exampleEn: z.string().trim().max(2000),
    exampleUk: z.string().trim().max(2000),
    note: z.string().trim().max(4000),
    action: z.enum(["create", "skip", "merge", "separate"]),
    merge: z
      .strictObject({
        cardId: z.uuid(),
        revision: z.number().int().positive(),
      })
      .optional(),
  })
  .refine((value) => (value.action === "merge") === !!value.merge)
  .refine(
    (value) =>
      value.action === "skip" || (!!value.english && !!value.ukrainian),
  );

export const batchSchema = z.strictObject({
  requestId: z.uuid(),
  target: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("existing"), collectionId: z.uuid() }),
    z.strictObject({
      kind: z.literal("new"),
      collectionId: z.uuid(),
      title: z.string().trim().min(1).max(160),
    }),
  ]),
  cards: z
    .array(draft)
    .min(1)
    .max(50)
    .refine(
      (cards) =>
        new Set(cards.map((card) => card.itemId)).size === cards.length,
    )
    .refine((cards) => cards.some((card) => card.action !== "skip")),
}) satisfies z.ZodType<AnalysisCardBatch>;

export function normalizeCardText(value: string) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
}
