import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import pg from "pg";
import type {
  AnalysisCardBatch,
  AnalysisCardBatchResult,
  SongAnalysisResponse,
} from "@english/contracts";
import { migrateDatabase } from "../src/db/migrate.js";
import { app } from "../src/app.js";
import { closeDatabasePool } from "../src/db/pool.js";
import { wordSourceSchema } from "../src/learning/schemas.js";
import {
  createLibrarySong,
  attachAnalysis,
  updateLibrarySong,
} from "../src/song-library/repository.js";
import { createCard, createCollection } from "../src/collections/repository.js";
import {
  createSession,
  changeDirection,
  abandon,
} from "../src/flashcards/repository.js";

const testUrl = process.env.TEST_DATABASE_URL;
test(
  "analysis card batches are atomic, replayable, source-preserving and ready for targeted study",
  { skip: !testUrl },
  async (t) => {
    const schema = "test_" + randomBytes(8).toString("hex");
    const admin = new pg.Pool({ connectionString: testUrl });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: testUrl,
      options: `-c search_path=${schema}`,
    });
    const previous = process.env.DATABASE_URL;
    const scoped = new URL(testUrl!);
    scoped.searchParams.set("options", `-c search_path=${schema}`);
    process.env.DATABASE_URL = scoped.toString();
    const server = app.listen(0, "127.0.0.1");
    t.after(async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await closeDatabasePool();
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    });
    await once(server, "listening");
    await migrateDatabase(pool);
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}/api`;
    const songId = randomUUID(),
      analysisId = randomUUID(),
      collectionId = randomUUID();
    const lyrics = "Hold on\nLet go";
    const songInput = {
      title: "Practice",
      artist: "Example",
      lyrics,
      spotifyUrl: null,
    };
    const { song } = await createLibrarySong(pool, songId, songInput);
    const result: SongAnalysisResponse = {
      model: "test",
      rejectedQuotes: 0,
      analysis: {
        summaryUk: "Приклад",
        vocabulary: [
          {
            expression: "hold on",
            quote: "Hold on",
            meaningUk: "триматися",
            explanationUk: "Тримайся",
            exampleEn: "Hold on to the rail.",
          },
          {
            expression: "let go",
            quote: "Let go",
            meaningUk: "відпустити",
            explanationUk: "Відпусти",
            exampleEn: "Let go of the rope.",
          },
        ],
        grammar: [
          {
            construction: "Imperative",
            quote: "Hold on",
            explanationUk: "Наказ",
            exampleEn: "Hold on.",
          },
        ],
        subtext: [],
      },
    };
    await attachAnalysis(pool, songId, {
      requestId: analysisId,
      lyrics,
      lyricsHash: song.lyricsHash,
      result,
      mode: "standard",
    });
    // Old analyses must use their own immutable lyrics after a song edit.
    await updateLibrarySong(pool, songId, song.revision, {
      ...songInput,
      lyrics: "A different song",
    });
    const endpoint = `/song-library/${songId}/analyses/${analysisId}/card-batches`;
    const call = (path: string, data?: unknown, origin?: string) =>
      fetch(base + path, {
        method: data ? "POST" : "GET",
        headers: {
          ...(data ? { "Content-Type": "application/json" } : {}),
          ...(origin ? { origin } : {}),
        },
        body: data ? JSON.stringify(data) : undefined,
      });
    const draft = {
      itemId: "vocabulary:0",
      english: "Hold on",
      ukrainian: "триматися",
      exampleEn: "Hold on to the rail.",
      exampleUk: "Тримайся за поручень.",
      note: "Контекст",
      action: "create" as const,
    };
    const batch: AnalysisCardBatch = {
      requestId: randomUUID(),
      target: { kind: "new", collectionId, title: "From music" },
      cards: [draft],
    };
    assert.equal(
      (await call(endpoint, batch, "https://evil.example")).status,
      403,
    );
    assert.equal(
      (await call(endpoint, { ...batch, cards: [{ ...draft, ukrainian: "" }] }))
        .status,
      400,
    );
    assert.equal(
      (
        await call(endpoint, {
          ...batch,
          cards: [{ ...draft, itemId: "vocabulary:99" }],
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await pool.query("SELECT id FROM collections WHERE id=$1", [
          collectionId,
        ])
      ).rowCount,
      0,
    );
    const concurrent = await Promise.all([
      call(endpoint, batch),
      call(endpoint, batch),
    ]);
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 201]);
    const saved = (await concurrent[0].json()) as AnalysisCardBatchResult;
    const cardId = saved.cardIds[0];
    assert.equal(saved.added, 1);
    assert.equal((await call(endpoint, batch)).status, 200);
    assert.equal(
      (
        await call(endpoint, {
          ...batch,
          cards: [{ ...draft, note: "Changed" }],
        })
      ).status,
      409,
    );
    const details = await (await call(`/collections/${collectionId}`)).json();
    assert.equal(details.cards.length, 1);
    assert.equal(details.cards[0].songSources[0].quote, "Hold on");
    assert.equal(details.cards[0].songSources[0].analysisId, analysisId);
    assert.equal(details.cards[0].songSources[0].title, "Practice");
    assert.equal(details.cards[0].source, undefined);
    const storedSource = (
      await pool.query("SELECT source FROM cards WHERE id=$1", [cardId])
    ).rows[0].source;
    assert.equal(wordSourceSchema.safeParse(storedSource).success, true);
    assert.equal(storedSource.itemId, "vocabulary:0");

    const toExisting = (
      cards: AnalysisCardBatch["cards"],
    ): AnalysisCardBatch => ({
      requestId: randomUUID(),
      target: { kind: "existing", collectionId },
      cards,
    });
    assert.equal(
      (
        await call(
          endpoint,
          toExisting([{ ...draft, english: "  ＨＯＬＤ   ON " }]),
        )
      ).status,
      409,
    );
    assert.equal(
      (await call(endpoint, toExisting([{ ...draft, action: "separate" }])))
        .status,
      409,
    );
    assert.equal(
      (await call(endpoint, toExisting([{ ...draft, ukrainian: "зачекати" }])))
        .status,
      409,
    );
    assert.equal(
      (
        await call(
          endpoint,
          toExisting([{ ...draft, ukrainian: "зачекати", action: "separate" }]),
        )
      ).status,
      201,
    );
    await pool.query(
      "INSERT INTO card_progress (card_id,direction,stage,review_count,lapses,content_version) VALUES ($1,'en-to-uk',4,5,0,1)",
      [cardId],
    );
    const merge = toExisting([
      {
        ...draft,
        exampleEn: "New context",
        note: "A new note",
        action: "merge",
        merge: { cardId, revision: 1 },
      },
    ]);
    const enriched = await call(endpoint, merge);
    assert.equal(enriched.status, 201);
    assert.equal((await enriched.json()).merged, 1);
    assert.equal(
      (
        await pool.query("SELECT stage FROM card_progress WHERE card_id=$1", [
          cardId,
        ])
      ).rows[0].stage,
      4,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT example_en,content_version FROM cards WHERE id=$1",
          [cardId],
        )
      ).rows[0].example_en,
      draft.exampleEn,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT source FROM card_song_sources WHERE card_id=$1",
          [cardId],
        )
      ).rows[0].source.note,
      "A new note",
    );
    assert.equal(
      (await call(endpoint, { ...merge, requestId: randomUUID() })).status,
      409,
    );
    const fresh = {
      ...draft,
      itemId: "vocabulary:1",
      english: "let go",
      ukrainian: "відпустити",
    };
    assert.equal(
      (await call(endpoint, toExisting([fresh, merge.cards[0]]))).status,
      409,
    );
    assert.equal(
      (await pool.query("SELECT id FROM cards WHERE english='let go'"))
        .rowCount,
      0,
    );
    const another = toExisting([fresh]);
    const sameDifferentRequests = await Promise.all([
      call(endpoint, another),
      call(endpoint, { ...another, requestId: randomUUID() }),
    ]);
    assert.deepEqual(
      sameDifferentRequests.map((r) => r.status).sort(),
      [201, 409],
    );
    const skipped = await call(
      endpoint,
      toExisting([
        { ...draft, action: "skip" },
        {
          ...fresh,
          itemId: "grammar:0",
          english: "Hold tight",
          ukrainian: "тримайся міцно",
        },
      ]),
    );
    assert.equal(skipped.status, 201);
    assert.equal((await skipped.json()).skipped, 1);

    const foreignCollection = randomUUID(),
      foreignCard = randomUUID();
    await createCollection(pool, foreignCollection, {
      title: "Other",
      description: "",
      enabledDirections: ["en-to-uk"],
    });
    await createCard(
      pool,
      foreignCollection,
      foreignCard,
      { ...draft, acceptedAnswers: { english: [], ukrainian: [] }, tags: [] },
      false,
    );
    assert.equal(
      (
        await call(
          endpoint,
          toExisting([
            {
              ...draft,
              action: "merge",
              merge: { cardId: foreignCard, revision: 1 },
            },
          ]),
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await call(
          `/song-library/${randomUUID()}/analyses/${analysisId}/card-batches`,
          toExisting([fresh]),
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await call("/flashcard-sessions", {
          id: randomUUID(),
          collectionId,
          direction: "en-to-uk",
          cardIds: [foreignCard],
        })
      ).status,
      409,
    );

    const sessionId = randomUUID();
    const started = await call("/flashcard-sessions", {
      id: sessionId,
      collectionId,
      direction: "en-to-uk",
      cardIds: [cardId],
    });
    assert.equal(started.status, 200);
    assert.equal((await started.json()).session.total, 1);
    assert.equal(
      (
        await call("/flashcard-sessions", {
          id: sessionId,
          collectionId,
          direction: "en-to-uk",
          cardIds: [cardId],
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call("/flashcard-sessions", {
          id: sessionId,
          collectionId,
          direction: "en-to-uk",
        })
      ).status,
      409,
    );
    const mixed = await changeDirection(
      pool,
      sessionId,
      "en-to-uk",
      "en-to-uk",
      "mixed",
      "single",
    );
    assert.equal(mixed?.total, 2);
    assert.deepEqual(
      (
        await pool.query(
          "SELECT DISTINCT card_id FROM flashcard_session_cards WHERE session_id=$1",
          [sessionId],
        )
      ).rows.map((row) => row.card_id),
      [cardId],
    );
    await abandon(pool, sessionId);
    const allSessionId = randomUUID();
    await createSession(pool, allSessionId, collectionId, "en-to-uk");
    const blocked = await call("/flashcard-sessions", {
      id: randomUUID(),
      collectionId,
      direction: "en-to-uk",
      cardIds: [cardId],
    });
    assert.equal(blocked.status, 409);
    assert.equal((await blocked.json()).code, "active");

    await pool.query("DELETE FROM songs WHERE id=$1", [songId]);
    assert.equal(
      (await pool.query("SELECT id FROM cards WHERE id=$1", [cardId])).rowCount,
      1,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT source FROM card_song_sources WHERE card_id=$1",
          [cardId],
        )
      ).rows[0].source.quote,
      "Hold on",
    );
    assert.equal((await call(endpoint, batch)).status, 200);
  },
);
