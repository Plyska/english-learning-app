import type { Pool, PoolClient } from "pg";
import type { Direction } from "../collections/repository.js";
import { isCorrectAnswer, nextSchedule } from "./learning.js";

type Mode = "cards" | "written";
type Scope = "all" | "due";
type DirectionMode = "single" | "mixed";
type QueueItem = { cardId: string; direction: Direction };

export class StudyError extends Error {
  constructor(
    public code:
      | "missing"
      | "conflict"
      | "empty"
      | "direction"
      | "nothing_due"
      | "invalid_mode"
      | "alternatives_full"
      | "active",
  ) {
    super(code);
  }
}
type Session = {
  selected_card_ids: string[] | null;
  id: string;
  collection_id: string;
  direction: Direction;
  direction_mode: DirectionMode;
  mode: Mode;
  scope: Scope;
  round: number;
  completed_at: Date | null;
  ended_early: boolean;
  title: string;
};
type Item = {
  card_id: string;
  direction: Direction;
  position: number;
  result: "known" | "unknown" | null;
  english: string;
  ukrainian: string;
  example_en: string | null;
  example_uk: string | null;
  note: string | null;
  content_version: number;
};
async function transaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const value = await fn(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
async function state(client: Pool | PoolClient, id: string) {
  const result = await client.query<Session>(
    `SELECT s.*, c.title FROM flashcard_sessions s JOIN collections c ON c.id=s.collection_id WHERE s.id=$1`,
    [id],
  );
  const session = result.rows[0];
  if (!session) return null;
  const rows = await client.query<Item>(
    `SELECT f.card_id, f.direction, f.position, f.result, c.english, c.ukrainian, c.example_en, c.example_uk, c.note, c.content_version FROM flashcard_session_cards f JOIN cards c ON c.id=f.card_id WHERE f.session_id=$1 AND f.round=$2 ORDER BY f.position`,
    [id, session.round],
  );
  const items = rows.rows;
  const known = items.filter((i) => i.result === "known").length;
  const unknown = items.filter((i) => i.result === "unknown").length;
  const totals = await client.query<{
    cards: string;
    mistakes: string;
    next_due: Date | null;
  }>(
    `SELECT count(DISTINCT e.card_id) AS cards,
       count(DISTINCT e.id) FILTER (WHERE e.result='incorrect') AS mistakes,
       min(p.due_at) AS next_due
     FROM review_events e LEFT JOIN card_progress p ON p.card_id=e.card_id AND p.direction=e.direction
     WHERE e.session_id=$1`,
    [id],
  );
  return {
    id: session.id,
    collectionId: session.collection_id,
    title: session.title,
    direction: session.direction,
    directionMode: session.direction_mode,
    mode: session.mode,
    scope: session.scope,
    summary: {
      cards: Number(totals.rows[0].cards),
      mistakes: Number(totals.rows[0].mistakes),
      nextDue: totals.rows[0].next_due?.toISOString() ?? null,
    },
    round: session.round,
    completed: session.completed_at !== null,
    endedEarly: session.ended_early,
    total: items.length,
    known,
    unknown,
    current: items.find((i) => i.result === null)
      ? (() => {
          const card = items.find((i) => i.result === null)!;
          return {
            id: card.card_id,
            direction: card.direction,
            english: card.english,
            ukrainian: card.ukrainian,
            exampleEn: card.example_en ?? "",
            exampleUk: card.example_uk ?? "",
            note: card.note ?? "",
            contentVersion: card.content_version,
          };
        })()
      : null,
  };
}
export async function getSession(pool: Pool, id: string) {
  return state(pool, id);
}
export async function activeSession(pool: Pool, collectionId: string) {
  const result = await pool.query<{ id: string }>(
    "SELECT id FROM flashcard_sessions WHERE collection_id=$1 AND completed_at IS NULL ORDER BY started_at DESC,id DESC LIMIT 1",
    [collectionId],
  );
  return result.rows[0] ? state(pool, result.rows[0].id) : null;
}
async function queueCandidates(
  client: PoolClient,
  collectionId: string,
  directions: Direction[],
  scope: Scope,
  excluded: QueueItem[] = [],
  sessionId?: string,
  sessionRound?: number,
  selectedCardIds?: string[],
) {
  const result = await client.query<{
    id: string;
    direction: Direction;
    fresh: boolean;
  }>(
    `SELECT c.id,d.direction,(p.card_id IS NULL) AS fresh
     FROM cards c CROSS JOIN unnest($2::text[]) WITH ORDINALITY AS d(direction,ord)
     LEFT JOIN card_progress p ON p.card_id=c.id AND p.direction=d.direction
     WHERE c.collection_id=$1
       AND ($3::text <> 'due' OR p.card_id IS NULL OR p.due_at IS NULL OR p.due_at<=now())
       AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM flashcard_session_cards old WHERE old.session_id=$4 AND old.round=$5 AND old.card_id=c.id))
       AND ($6::uuid[] IS NULL OR c.id=ANY($6))
     ORDER BY CASE WHEN $3='due' AND p.card_id IS NULL THEN 1 ELSE 0 END,
       CASE WHEN $3='due' THEN p.due_at END NULLS FIRST, lower(c.english), c.id, d.ord`,
    [
      collectionId,
      directions,
      scope,
      sessionId ?? null,
      sessionRound ?? null,
      selectedCardIds ?? null,
    ],
  );
  const removed = new Set(
    excluded.map((item) => `${item.cardId}:${item.direction}`),
  );
  let newCount = 0;
  return result.rows
    .filter((row) => {
      if (removed.has(`${row.id}:${row.direction}`)) return false;
      if (scope === "due" && row.fresh && ++newCount > 20) return false;
      return true;
    })
    .map((row) => ({ cardId: row.id, direction: row.direction }));
}
async function insertQueue(
  client: PoolClient,
  sessionId: string,
  round: number,
  items: QueueItem[],
) {
  if (!items.length) return;
  await client.query(
    `INSERT INTO flashcard_session_cards (session_id,card_id,direction,round,position)
    SELECT $1,x.id,x.direction,$2,((SELECT COALESCE(max(position),-1) FROM flashcard_session_cards WHERE session_id=$1 AND round=$2)+x.ord)::integer
    FROM unnest($3::uuid[],$4::text[]) WITH ORDINALITY AS x(id,direction,ord)`,
    [
      sessionId,
      round,
      items.map((item) => item.cardId),
      items.map((item) => item.direction),
    ],
  );
}
function directionsFor(
  direction: Direction,
  directionMode: DirectionMode,
): Direction[] {
  return directionMode === "mixed"
    ? [direction, direction === "en-to-uk" ? "uk-to-en" : "en-to-uk"]
    : [direction];
}
export async function createSession(
  pool: Pool,
  id: string,
  collectionId: string,
  direction: Direction,
  mode: Mode = "cards",
  scope: Scope = "all",
  selectedCardIds?: string[],
) {
  const selection = selectedCardIds ? [...selectedCardIds].sort() : null;
  return transaction(pool, async (client) => {
    const collection = await client.query<{ enabled_directions: Direction[] }>(
      "SELECT enabled_directions FROM collections WHERE id=$1 FOR UPDATE",
      [collectionId],
    );
    if (!collection.rows[0]) throw new StudyError("missing");
    const existing = await client.query<Session>(
      "SELECT * FROM flashcard_sessions WHERE id=$1",
      [id],
    );
    if (existing.rows[0]) {
      if (
        existing.rows[0].collection_id !== collectionId ||
        existing.rows[0].direction !== direction ||
        existing.rows[0].mode !== mode ||
        existing.rows[0].scope !== scope ||
        JSON.stringify(existing.rows[0].selected_card_ids) !==
          JSON.stringify(selection)
      )
        throw new StudyError("conflict");
      return state(client, id);
    }
    const active = await client.query<{
      id: string;
      selected_card_ids: string[] | null;
    }>(
      "SELECT id,selected_card_ids FROM flashcard_sessions WHERE collection_id=$1 AND completed_at IS NULL ORDER BY started_at DESC,id DESC LIMIT 1",
      [collectionId],
    );
    if (active.rows[0]) {
      const activeState = await state(client, active.rows[0].id);
      if (
        activeState?.mode !== mode ||
        activeState.scope !== scope ||
        JSON.stringify(active.rows[0].selected_card_ids) !==
          JSON.stringify(selection)
      )
        throw new StudyError("active");
      return activeState;
    }
    const cards = await queueCandidates(
      client,
      collectionId,
      [direction],
      scope,
      [],
      undefined,
      undefined,
      selection ?? undefined,
    );
    if (selection && cards.length !== selection.length)
      throw new StudyError("conflict");
    if (!cards.length)
      throw new StudyError(scope === "due" ? "nothing_due" : "empty");
    await client.query(
      "INSERT INTO flashcard_sessions (id,collection_id,direction,mode,scope,selected_card_ids) VALUES ($1,$2,$3,$4,$5,$6)",
      [id, collectionId, direction, mode, scope, selection],
    );
    await insertQueue(client, id, 1, cards);
    return state(client, id);
  });
}
async function lockSession(client: PoolClient, id: string) {
  const found = await client.query<{ collection_id: string }>(
    "SELECT collection_id FROM flashcard_sessions WHERE id=$1",
    [id],
  );
  if (!found.rows[0]) throw new StudyError("missing");
  await client.query("SELECT id FROM collections WHERE id=$1 FOR UPDATE", [
    found.rows[0].collection_id,
  ]);
  const result = await client.query<Session>(
    "SELECT * FROM flashcard_sessions WHERE id=$1 FOR UPDATE",
    [id],
  );
  if (!result.rows[0]) throw new StudyError("missing");
  return result.rows[0];
}
type CommonAnswer = {
  cardId: string;
  round: number;
  responseId: string;
  timeZone: string;
  direction: Direction;
};
type Answer = CommonAnswer &
  (
    | { kind: "cards"; result: "known" | "unknown" }
    | {
        kind: "written";
        answerText: string;
        overrideCorrect: boolean;
        saveAlternative: boolean;
      }
  );
type CurrentCard = {
  content_version: number;
  english: string;
  ukrainian: string;
  accepted_answers: { english: string[]; ukrainian: string[] };
};
async function currentCard(
  client: PoolClient,
  session: Session,
  input: { cardId: string; round: number; direction: Direction },
) {
  if (session.completed_at || session.round !== input.round)
    throw new StudyError("conflict");
  const current = await client.query<{ card_id: string; direction: Direction }>(
    "SELECT card_id,direction FROM flashcard_session_cards WHERE session_id=$1 AND round=$2 AND result IS NULL ORDER BY position LIMIT 1",
    [session.id, session.round],
  );
  if (
    current.rows[0]?.card_id !== input.cardId ||
    current.rows[0]?.direction !== input.direction
  )
    throw new StudyError("conflict");
  const cards = await client.query<CurrentCard>(
    "SELECT content_version,english,ukrainian,accepted_answers FROM cards WHERE id=$1 AND collection_id=$2 FOR UPDATE",
    [input.cardId, session.collection_id],
  );
  if (!cards.rows[0]) throw new StudyError("conflict");
  return cards.rows[0];
}
function expectedAnswer(card: CurrentCard, direction: Direction) {
  return direction === "en-to-uk"
    ? {
        expected: card.ukrainian,
        alternatives: card.accepted_answers.ukrainian,
        key: "ukrainian" as const,
      }
    : {
        expected: card.english,
        alternatives: card.accepted_answers.english,
        key: "english" as const,
      };
}
export async function checkWritten(
  pool: Pool,
  id: string,
  input: {
    cardId: string;
    round: number;
    direction: Direction;
    answerText: string;
  },
) {
  return transaction(pool, async (client) => {
    const session = await lockSession(client, id);
    if (session.mode !== "written") throw new StudyError("invalid_mode");
    const card = await currentCard(client, session, input);
    const expected = expectedAnswer(card, input.direction);
    return {
      correct: isCorrectAnswer(
        input.answerText,
        expected.expected,
        expected.alternatives,
      ),
      expected: expected.expected,
      alternatives: expected.alternatives,
    };
  });
}
export async function answer(pool: Pool, id: string, input: Answer) {
  return transaction(pool, async (client) => {
    const session = await lockSession(client, id);
    if (session.mode !== input.kind) throw new StudyError("invalid_mode");
    const replay = await client.query<{
      session_id: string;
      card_id: string;
      round: number;
      result: string;
      direction: Direction;
      answer_text: string | null;
      overridden: boolean;
      saved_alternative: boolean;
    }>(
      `SELECT f.session_id,f.card_id,f.round,f.result,e.direction,f.answer_text,f.overridden,f.saved_alternative
       FROM flashcard_session_cards f JOIN review_events e ON e.id=f.response_id WHERE f.response_id=$1`,
      [input.responseId],
    );
    if (replay.rows[0]) {
      const r = replay.rows[0];
      if (
        r.session_id !== id ||
        r.card_id !== input.cardId ||
        r.round !== input.round ||
        r.direction !== input.direction ||
        (input.kind === "cards" && r.result !== input.result) ||
        (input.kind === "written" &&
          (r.answer_text !== input.answerText ||
            r.overridden !== input.overrideCorrect ||
            r.saved_alternative !== input.saveAlternative))
      )
        throw new StudyError("conflict");
      return state(client, id);
    }
    const card = await currentCard(client, session, input);
    let result: "known" | "unknown";
    if (input.kind === "written") {
      const expected = expectedAnswer(card, input.direction);
      const correct = isCorrectAnswer(
        input.answerText,
        expected.expected,
        expected.alternatives,
      );
      if (
        (input.overrideCorrect && correct) ||
        (input.saveAlternative && !input.overrideCorrect)
      )
        throw new StudyError("conflict");
      result = correct || input.overrideCorrect ? "known" : "unknown";
      if (input.saveAlternative) {
        if (expected.alternatives.length >= 30)
          throw new StudyError("alternatives_full");
        card.accepted_answers[expected.key].push(input.answerText.trim());
        await client.query(
          "UPDATE cards SET accepted_answers=$1,revision=revision+1 WHERE id=$2",
          [JSON.stringify(card.accepted_answers), input.cardId],
        );
        await client.query(
          "UPDATE collections SET revision=revision+1,updated_at=now() WHERE id=$1",
          [session.collection_id],
        );
      }
    } else result = input.result;
    const progress = await client.query<{
      stage: number;
      due_at: Date | null;
      review_count: number;
      lapses: number;
    }>(
      "SELECT stage,due_at,review_count,lapses FROM card_progress WHERE card_id=$1 AND direction=$2 FOR UPDATE",
      [input.cardId, input.direction],
    );
    const old = progress.rows[0];
    const now = new Date();
    const schedule = nextSchedule(
      old ? { stage: old.stage, dueAt: old.due_at, lapses: old.lapses } : null,
      result === "known",
      now,
    );
    await client.query(
      `INSERT INTO card_progress (card_id,direction,stage,due_at,last_reviewed_at,review_count,lapses,content_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (card_id,direction) DO UPDATE SET stage=EXCLUDED.stage,due_at=EXCLUDED.due_at,last_reviewed_at=EXCLUDED.last_reviewed_at,review_count=EXCLUDED.review_count,lapses=EXCLUDED.lapses,content_version=EXCLUDED.content_version`,
      [
        input.cardId,
        input.direction,
        schedule.stage,
        schedule.dueAt,
        now,
        (old?.review_count ?? 0) + 1,
        schedule.lapses,
        card.content_version,
      ],
    );
    await client.query(
      `INSERT INTO review_events (id,session_id,card_id,collection_id,direction,mode,result,reviewed_at,local_date,time_zone,duration_ms,schedule_changed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,($8::timestamptz AT TIME ZONE $9)::date,$9,0,$10)`,
      [
        input.responseId,
        id,
        input.cardId,
        session.collection_id,
        input.direction,
        input.kind === "written" ? "written" : "review",
        result === "known" ? "correct" : "incorrect",
        now,
        input.timeZone,
        schedule.changed,
      ],
    );
    await client.query(
      "UPDATE flashcard_session_cards SET result=$1,response_id=$2,answer_text=$3,overridden=$4,saved_alternative=$5 WHERE session_id=$6 AND round=$7 AND card_id=$8 AND direction=$9",
      [
        result,
        input.responseId,
        input.kind === "written" ? input.answerText : null,
        input.kind === "written" && input.overrideCorrect,
        input.kind === "written" && input.saveAlternative,
        id,
        session.round,
        input.cardId,
        input.direction,
      ],
    );
    const counts = await client.query<{ remaining: string; unknown: string }>(
      "SELECT count(*) FILTER (WHERE result IS NULL) AS remaining,count(*) FILTER (WHERE result='unknown') AS unknown FROM flashcard_session_cards WHERE session_id=$1 AND round=$2",
      [id, session.round],
    );
    if (
      Number(counts.rows[0].remaining) === 0 &&
      Number(counts.rows[0].unknown) === 0
    )
      await client.query(
        "UPDATE flashcard_sessions SET completed_at=now() WHERE id=$1",
        [id],
      );
    return state(client, id);
  });
}
export async function changeDirection(
  pool: Pool,
  id: string,
  direction: Direction,
  expectedDirection: Direction,
  directionMode: DirectionMode = "single",
  expectedMode: DirectionMode = "single",
) {
  return transaction(pool, async (client) => {
    const session = await lockSession(client, id);
    const alreadyChanged =
      session.direction === direction &&
      session.direction_mode === directionMode;
    if (
      session.completed_at ||
      (!alreadyChanged &&
        (session.direction !== expectedDirection ||
          session.direction_mode !== expectedMode))
    )
      throw new StudyError("conflict");
    if (alreadyChanged) return state(client, id);
    const rows = await client.query<{
      card_id: string;
      direction: Direction;
      result: string | null;
    }>(
      "SELECT card_id,direction,result FROM flashcard_session_cards WHERE session_id=$1 AND round=$2 ORDER BY position",
      [id, session.round],
    );
    const graded = rows.rows
      .filter((row) => row.result !== null)
      .map((row) => ({ cardId: row.card_id, direction: row.direction }));
    let next: QueueItem[];
    if (
      session.scope === "all" &&
      session.direction_mode === "single" &&
      directionMode === "single"
    ) {
      const used = new Set(
        graded
          .filter((item) => item.direction === direction)
          .map((item) => item.cardId),
      );
      next = rows.rows
        .filter((row) => row.result === null && !used.has(row.card_id))
        .map((row) => ({ cardId: row.card_id, direction }));
    } else {
      next = await queueCandidates(
        client,
        session.collection_id,
        directionsFor(direction, directionMode),
        session.scope,
        graded,
        session.scope === "all" || session.round > 1 ? id : undefined,
        session.scope === "all" || session.round > 1
          ? session.round
          : undefined,
      );
    }
    if (!next.length) throw new StudyError("nothing_due");
    await client.query(
      "DELETE FROM flashcard_session_cards WHERE session_id=$1 AND round=$2 AND result IS NULL",
      [id, session.round],
    );
    await insertQueue(client, id, session.round, next);
    await client.query(
      "UPDATE flashcard_sessions SET direction=$1,direction_mode=$2 WHERE id=$3",
      [direction, directionMode, id],
    );
    return state(client, id);
  });
}
export async function nextRound(pool: Pool, id: string, expectedRound: number) {
  return transaction(pool, async (client) => {
    const session = await lockSession(client, id);
    if (session.round === expectedRound + 1) return state(client, id);
    if (session.completed_at || session.round !== expectedRound)
      throw new StudyError("conflict");
    const counts = await client.query<{ remaining: string; unknown: string }>(
      "SELECT count(*) FILTER (WHERE result IS NULL) AS remaining,count(*) FILTER (WHERE result='unknown') AS unknown FROM flashcard_session_cards WHERE session_id=$1 AND round=$2",
      [id, session.round],
    );
    if (
      Number(counts.rows[0].remaining) > 0 ||
      Number(counts.rows[0].unknown) === 0
    )
      throw new StudyError("conflict");
    const failures = await client.query<{
      card_id: string;
      direction: Direction;
    }>(
      "SELECT card_id,direction FROM flashcard_session_cards WHERE session_id=$1 AND round=$2 AND result='unknown' ORDER BY position",
      [id, session.round],
    );
    const seen = new Set<string>();
    const retry = failures.rows
      .map((row) => ({
        cardId: row.card_id,
        direction:
          session.direction_mode === "mixed"
            ? row.direction
            : session.direction,
      }))
      .filter((item) => {
        const key = `${item.cardId}:${item.direction}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    await insertQueue(client, id, session.round + 1, retry);
    await client.query(
      "UPDATE flashcard_sessions SET round=round+1 WHERE id=$1",
      [id],
    );
    return state(client, id);
  });
}
export async function abandon(pool: Pool, id: string) {
  return transaction(pool, async (client) => {
    await lockSession(client, id);
    await client.query(
      "UPDATE flashcard_sessions SET ended_early=true, completed_at=now() WHERE id=$1 AND completed_at IS NULL",
      [id],
    );
    return state(client, id);
  });
}
