import type { Pool, PoolClient } from "pg";
import type { AnalysisCardSource } from "@english/contracts";

export type Direction = "en-to-uk" | "uk-to-en";
export type PartOfSpeech = "noun" | "adj" | "verb" | "phrase";
export type CollectionInput = {
  title: string;
  description: string;
  enabledDirections: Direction[];
};
export type CardInput = {
  english: string;
  ukrainian: string;
  acceptedAnswers: { english: string[]; ukrainian: string[] };
  exampleEn: string;
  exampleUk: string;
  note: string;
  tags: string[];
  partOfSpeech?: PartOfSpeech | null;
};

export class ConflictError extends Error {
  constructor(public kind: "stale" | "duplicate" | "id") {
    super(kind);
  }
}

type CollectionRow = {
  id: string;
  title: string;
  description: string;
  enabled_directions: Direction[];
  created_at: Date;
  updated_at: Date;
  revision: number;
  card_count?: string;
};
type CardRow = {
  song_sources?: AnalysisCardSource[];
  id: string;
  collection_id: string;
  english: string;
  ukrainian: string;
  accepted_answers: CardInput["acceptedAnswers"];
  example_en: string | null;
  example_uk: string | null;
  note: string | null;
  tags: string[];
  part_of_speech: PartOfSpeech | null;
  content_version: number;
  revision: number;
  progress: Record<string, { stage: number; reviewCount: number }>;
};

function collectionFromRow(row: CollectionRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    enabledDirections: row.enabled_directions,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    revision: row.revision,
    cardCount: Number(row.card_count ?? 0),
  };
}
function cardFromRow(row: CardRow) {
  return {
    id: row.id,
    collectionId: row.collection_id,
    english: row.english,
    ukrainian: row.ukrainian,
    acceptedAnswers: row.accepted_answers,
    exampleEn: row.example_en ?? "",
    exampleUk: row.example_uk ?? "",
    note: row.note ?? "",
    tags: row.tags,
    partOfSpeech: row.part_of_speech,
    contentVersion: row.content_version,
    revision: row.revision,
    progress: row.progress,
    songSources: row.song_sources ?? [],
  };
}

export async function listCollections(pool: Pool, query: string) {
  const { rows } = await pool.query<CollectionRow>(
    `SELECT c.*, (SELECT count(*) FROM cards card WHERE card.collection_id = c.id) AS card_count
     FROM collections c WHERE $1 = '' OR strpos(lower(c.title), lower($1)) > 0
       OR EXISTS (SELECT 1 FROM cards card WHERE card.collection_id = c.id
         AND (strpos(lower(card.english), lower($1)) > 0 OR strpos(lower(card.ukrainian), lower($1)) > 0))
     ORDER BY c.updated_at DESC, c.id`,
    [query],
  );
  return rows.map(collectionFromRow);
}

export async function getCollection(pool: Pool, id: string) {
  const collection = await pool.query<CollectionRow>(
    "SELECT c.*, (SELECT count(*) FROM cards WHERE collection_id = c.id) AS card_count FROM collections c WHERE id=$1",
    [id],
  );
  if (!collection.rows[0]) return null;
  const cards = await pool.query<CardRow>(
    `SELECT c.*, COALESCE((SELECT jsonb_agg(s.source ORDER BY s.analysis_id,s.item_id) FROM card_song_sources s WHERE s.card_id=c.id), '[]'::jsonb) AS song_sources,
     COALESCE(jsonb_object_agg(p.direction, jsonb_build_object('stage',p.stage,'reviewCount',p.review_count))
       FILTER (WHERE p.direction IS NOT NULL), '{}'::jsonb) AS progress
     FROM cards c LEFT JOIN card_progress p ON p.card_id=c.id
     WHERE c.collection_id=$1 GROUP BY c.id ORDER BY lower(c.english), c.id`,
    [id],
  );
  return {
    collection: collectionFromRow(collection.rows[0]),
    cards: cards.rows.map(cardFromRow),
  };
}

async function transaction<T>(
  pool: Pool,
  operation: (client: PoolClient) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function lockCollection(client: PoolClient, id: string) {
  const row = await client.query<CollectionRow>(
    "SELECT * FROM collections WHERE id=$1 FOR UPDATE",
    [id],
  );
  return row.rows[0] ?? null;
}
async function touchCollection(client: PoolClient, id: string) {
  await client.query(
    "UPDATE collections SET revision=revision+1, updated_at=now() WHERE id=$1",
    [id],
  );
}

type SessionQueue = { cardId: string; direction: Direction }[];
async function removeFromActiveSessions(
  client: PoolClient,
  ids: string[],
  enabledDirections?: Direction[],
) {
  if (!ids.length) return;
  await client.query(
    `DELETE FROM flashcard_session_cards f USING flashcard_sessions s
     WHERE f.session_id=s.id AND s.completed_at IS NULL AND f.card_id=ANY($1::uuid[])
       AND ($2::text[] IS NULL OR NOT (f.direction=ANY($2::text[])))`,
    [ids, enabledDirections ?? null],
  );
  await client.query(
    `UPDATE flashcard_sessions s SET completed_at=now()
     WHERE s.completed_at IS NULL
       AND s.collection_id IN (SELECT collection_id FROM cards WHERE id=ANY($1::uuid[]))
       AND NOT EXISTS (SELECT 1 FROM flashcard_session_cards f
         WHERE f.session_id=s.id AND f.round=s.round AND (f.result IS NULL OR f.result='unknown'))`,
    [ids],
  );
  const sessions = await client.query<{
    id: string;
    queue: SessionQueue;
    current_index: number;
  }>(
    `SELECT id,queue,current_index FROM study_sessions
     WHERE completed_at IS NULL AND EXISTS
       (SELECT 1 FROM jsonb_array_elements(queue) item WHERE item->>'cardId' = ANY($1::text[]))
     ORDER BY id FOR UPDATE`,
    [ids],
  );
  const removed = new Set(ids);
  const shouldRemove = (item: SessionQueue[number]) =>
    removed.has(item.cardId) &&
    (!enabledDirections || !enabledDirections.includes(item.direction));
  for (const session of sessions.rows) {
    const before = session.queue
      .slice(0, session.current_index)
      .filter(shouldRemove).length;
    const queue = session.queue.filter((item) => !shouldRemove(item));
    await client.query(
      "UPDATE study_sessions SET queue=$1,current_index=$2 WHERE id=$3",
      [JSON.stringify(queue), session.current_index - before, session.id],
    );
  }
}

export async function createCollection(
  pool: Pool | PoolClient,
  id: string,
  input: CollectionInput,
) {
  const result = await pool.query<CollectionRow>(
    `INSERT INTO collections (id,title,description,enabled_directions,created_at,updated_at)
     VALUES ($1,$2,$3,$4,now(),now()) ON CONFLICT (id) DO NOTHING RETURNING *`,
    [id, input.title, input.description, input.enabledDirections],
  );
  if (!result.rows[0]) {
    const existing = await pool.query<CollectionRow>(
      "SELECT * FROM collections WHERE id=$1",
      [id],
    );
    const row = existing.rows[0];
    if (
      !row ||
      row.title !== input.title ||
      row.description !== input.description ||
      JSON.stringify(row.enabled_directions) !==
        JSON.stringify(input.enabledDirections)
    )
      throw new ConflictError("id");
    return { collection: collectionFromRow(row), created: false };
  }
  return { collection: collectionFromRow(result.rows[0]), created: true };
}

export async function updateCollection(
  pool: Pool,
  id: string,
  revision: number,
  input: CollectionInput,
) {
  return transaction(pool, async (client) => {
    const current = await lockCollection(client, id);
    if (!current) return null;
    if (current.revision !== revision) throw new ConflictError("stale");
    if (
      current.enabled_directions.some(
        (direction) => !input.enabledDirections.includes(direction),
      )
    ) {
      const cards = await client.query<{ id: string }>(
        "SELECT id FROM cards WHERE collection_id=$1",
        [id],
      );
      await removeFromActiveSessions(
        client,
        cards.rows.map((card) => card.id),
        input.enabledDirections,
      );
    }
    const result = await client.query<CollectionRow>(
      "UPDATE collections SET title=$1,description=$2,enabled_directions=$3,revision=revision+1,updated_at=now() WHERE id=$4 RETURNING *",
      [input.title, input.description, input.enabledDirections, id],
    );
    return collectionFromRow(result.rows[0]);
  });
}

export async function deleteCollection(
  pool: Pool,
  id: string,
  revision: number,
) {
  return transaction(pool, async (client) => {
    const current = await lockCollection(client, id);
    if (!current) return;
    if (current.revision !== revision) throw new ConflictError("stale");
    const cards = await client.query<{ id: string }>(
      "SELECT id FROM cards WHERE collection_id=$1",
      [id],
    );
    await removeFromActiveSessions(
      client,
      cards.rows.map((card) => card.id),
    );
    await client.query("DELETE FROM collections WHERE id=$1", [id]);
  });
}

type CardPair = Pick<CardInput, "english" | "ukrainian">;

function pairKey(pair: CardPair) {
  const normalize = (value: string) =>
    value
      .normalize("NFKC")
      .trim()
      .replace(/\s+/gu, " ")
      .toLocaleLowerCase("uk");
  return JSON.stringify([normalize(pair.english), normalize(pair.ukrainian)]);
}

async function existingPairs(
  client: PoolClient,
  collectionId: string,
  excludedId?: string,
) {
  const { rows } = await client.query<CardPair>(
    "SELECT english, ukrainian FROM cards WHERE collection_id=$1 AND ($2::uuid IS NULL OR id <> $2)",
    [collectionId, excludedId ?? null],
  );
  return new Set(rows.map(pairKey));
}

async function hasDuplicate(
  client: PoolClient,
  collectionId: string,
  input: CardInput,
  excludedId?: string,
) {
  return (await existingPairs(client, collectionId, excludedId)).has(
    pairKey(input),
  );
}

async function insertNewPairs(
  client: PoolClient,
  collectionId: string,
  cards: CardPair[],
  known: Set<string>,
) {
  const fresh: CardPair[] = [];
  for (const card of cards) {
    const key = pairKey(card);
    if (known.has(key)) continue;
    known.add(key);
    fresh.push(card);
  }
  if (fresh.length) {
    await client.query(
      `INSERT INTO cards (id, collection_id, english, ukrainian, accepted_answers, content_version)
         SELECT gen_random_uuid(), $1, english, ukrainian, '{"english":[],"ukrainian":[]}'::jsonb, 1
         FROM jsonb_to_recordset($2::jsonb) AS pair(english text, ukrainian text)`,
      [collectionId, JSON.stringify(fresh)],
    );
    await touchCollection(client, collectionId);
  }
  return { added: fresh.length, skipped: cards.length - fresh.length };
}

export async function createImportedCollection(
  pool: Pool,
  id: string,
  title: string,
  cards: CardPair[],
) {
  return transaction(pool, async (client) => {
    const { created } = await createCollection(client, id, {
      title,
      description: "",
      enabledDirections: ["en-to-uk"],
    });
    if (!created) {
      // A retry after a lost response can only reopen the same collection.
      await lockCollection(client, id);
      const stored = await existingPairs(client, id);
      const requested = new Set(cards.map(pairKey));
      if (
        stored.size !== requested.size ||
        [...requested].some((key) => !stored.has(key))
      )
        throw new ConflictError("id");
      return { id, created };
    }
    await insertNewPairs(client, id, cards, new Set());
    return { id, created };
  });
}

export async function importCards(
  pool: Pool,
  collectionId: string,
  cards: CardPair[],
) {
  return transaction(pool, async (client) => {
    if (!(await lockCollection(client, collectionId))) return null;
    const known = await existingPairs(client, collectionId);
    return insertNewPairs(client, collectionId, cards, known);
  });
}

export async function createCard(
  pool: Pool,
  collectionId: string,
  id: string,
  input: CardInput,
  allowDuplicate: boolean,
) {
  return transaction(pool, (client) =>
    createCardInTransaction(client, collectionId, id, input, allowDuplicate),
  );
}

export async function createCardInTransaction(
  client: PoolClient,
  collectionId: string,
  id: string,
  input: CardInput,
  allowDuplicate: boolean,
) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [id]);
  if (!(await lockCollection(client, collectionId))) return null;
  const existing = await client.query<CardRow>(
    "SELECT *, '{}'::jsonb AS progress FROM cards WHERE id=$1",
    [id],
  );
  if (existing.rows[0]) {
    const row = cardFromRow(existing.rows[0]);
    const same =
      row.collectionId === collectionId &&
      row.english === input.english &&
      row.ukrainian === input.ukrainian &&
      JSON.stringify(row.acceptedAnswers.english) ===
        JSON.stringify(input.acceptedAnswers.english) &&
      JSON.stringify(row.acceptedAnswers.ukrainian) ===
        JSON.stringify(input.acceptedAnswers.ukrainian) &&
      row.exampleEn === input.exampleEn &&
      row.exampleUk === input.exampleUk &&
      row.note === input.note &&
      (input.partOfSpeech === undefined ||
        row.partOfSpeech === input.partOfSpeech) &&
      JSON.stringify(row.tags) === JSON.stringify(input.tags);
    if (!same) throw new ConflictError("id");
    return { card: row, created: false };
  }
  if (!allowDuplicate && (await hasDuplicate(client, collectionId, input)))
    throw new ConflictError("duplicate");
  const result = await client.query<CardRow>(
    `INSERT INTO cards (id,collection_id,english,ukrainian,accepted_answers,example_en,example_uk,note,tags,part_of_speech,content_version)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1) RETURNING *, '{}'::jsonb AS progress`,
    [
      id,
      collectionId,
      input.english,
      input.ukrainian,
      JSON.stringify(input.acceptedAnswers),
      input.exampleEn,
      input.exampleUk,
      input.note,
      input.tags,
      input.partOfSpeech ?? null,
    ],
  );
  await touchCollection(client, collectionId);
  return { card: cardFromRow(result.rows[0]), created: true };
}

export async function updateCard(
  pool: Pool,
  collectionId: string,
  id: string,
  revision: number,
  input: CardInput,
  allowDuplicate: boolean,
) {
  return transaction(pool, async (client) => {
    if (!(await lockCollection(client, collectionId))) return null;
    const current = await client.query<CardRow>(
      "SELECT *, '{}'::jsonb AS progress FROM cards WHERE id=$1 AND collection_id=$2 FOR UPDATE",
      [id, collectionId],
    );
    const row = current.rows[0];
    if (!row) return null;
    if (row.revision !== revision) throw new ConflictError("stale");
    const changed =
      row.english !== input.english || row.ukrainian !== input.ukrainian;
    if (
      changed &&
      !allowDuplicate &&
      (await hasDuplicate(client, collectionId, input, id))
    )
      throw new ConflictError("duplicate");
    if (changed) {
      await client.query("DELETE FROM card_progress WHERE card_id=$1", [id]);
      await removeFromActiveSessions(client, [id]);
    }
    const result = await client.query<CardRow>(
      `UPDATE cards SET english=$1,ukrainian=$2,accepted_answers=$3,example_en=$4,example_uk=$5,note=$6,tags=$7,
       content_version=content_version+$8, revision=revision+1,part_of_speech=$9 WHERE id=$10 RETURNING *, '{}'::jsonb AS progress`,
      [
        input.english,
        input.ukrainian,
        JSON.stringify(input.acceptedAnswers),
        input.exampleEn,
        input.exampleUk,
        input.note,
        input.tags,
        changed ? 1 : 0,
        input.partOfSpeech === undefined
          ? row.part_of_speech
          : input.partOfSpeech,
        id,
      ],
    );
    await touchCollection(client, collectionId);
    return cardFromRow(result.rows[0]);
  });
}

export async function deleteCard(
  pool: Pool,
  collectionId: string,
  id: string,
  revision: number,
) {
  return transaction(pool, async (client) => {
    if (!(await lockCollection(client, collectionId))) return;
    const current = await client.query<{ revision: number }>(
      "SELECT revision FROM cards WHERE id=$1 AND collection_id=$2 FOR UPDATE",
      [id, collectionId],
    );
    if (!current.rows[0]) return;
    if (current.rows[0].revision !== revision) throw new ConflictError("stale");
    await removeFromActiveSessions(client, [id]);
    await client.query("DELETE FROM cards WHERE id=$1 AND collection_id=$2", [
      id,
      collectionId,
    ]);
    await touchCollection(client, collectionId);
  });
}
