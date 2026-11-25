import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import pg from "pg";
import { migrateDatabase } from "../src/db/migrate.js";
import { app } from "../src/app.js";
import { closeDatabasePool } from "../src/db/pool.js";

const testUrl = process.env.TEST_DATABASE_URL;
test(
  "flashcard sessions persist rounds and apply each answer exactly once",
  { skip: !testUrl },
  async (t) => {
    const schema = "test_" + randomBytes(8).toString("hex");
    const admin = new pg.Pool({ connectionString: testUrl });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: testUrl,
      options: `-c search_path=${schema}`,
    });
    await migrateDatabase(pool);
    const previous = process.env.DATABASE_URL;
    const url = new URL(testUrl!);
    url.searchParams.set("options", `-c search_path=${schema}`);
    process.env.DATABASE_URL = url.toString();
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      await closeDatabasePool();
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    });
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const base = `http://127.0.0.1:${address.port}/api`;
    const call = (path: string, method = "GET", body?: unknown) =>
      fetch(base + path, {
        method,
        headers: body ? { "content-type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    type Session = {
      id: string;
      round: number;
      total: number;
      known: number;
      unknown: number;
      completed: boolean;
      current: { id: string } | null;
    };
    const sessionOf = async (res: Response) =>
      ((await res.json()) as { session: Session }).session;
    const collectionId = randomUUID();
    const first = randomUUID();
    const second = randomUUID();
    const sid = randomUUID();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,'Test',ARRAY['en-to-uk','uk-to-en'],now(),now())",
      [collectionId],
    );
    await pool.query(
      "INSERT INTO cards (id,collection_id,english,ukrainian,accepted_answers,content_version) VALUES ($1,$3,'alpha','альфа',$4,1),($2,$3,'bravo','браво',$4,1)",
      [
        first,
        second,
        collectionId,
        JSON.stringify({ english: [], ukrainian: [] }),
      ],
    );
    const create = { id: sid, collectionId, direction: "en-to-uk" };
    let session = await sessionOf(
      await call("/flashcard-sessions", "POST", create),
    );
    assert.equal(session.total, 2);
    assert.equal(session.current?.id, first);
    assert.equal(
      (await sessionOf(await call("/flashcard-sessions", "POST", create))).id,
      sid,
    );
    assert.equal(
      (
        await sessionOf(
          await call(`/flashcard-sessions/active?collectionId=${collectionId}`),
        )
      ).id,
      sid,
    );
    const wrong = {
      cardId: second,
      round: 1,
      result: "known",
      responseId: randomUUID(),
      timeZone: "Europe/Prague",
      direction: "en-to-uk",
    };
    assert.equal(
      (await call(`/flashcard-sessions/${sid}/answer`, "POST", wrong)).status,
      409,
    );
    const missed = { ...wrong, cardId: first, result: "unknown" };
    const concurrent = await Promise.all([
      call(`/flashcard-sessions/${sid}/answer`, "POST", missed),
      call(`/flashcard-sessions/${sid}/answer`, "POST", missed),
    ]);
    assert.deepEqual(
      concurrent.map((r) => r.status),
      [200, 200],
    );
    session = await sessionOf(concurrent[0]);
    assert.equal(session.unknown, 1);
    assert.equal(session.current?.id, second);
    assert.equal(
      Number(
        (
          await pool.query(
            "SELECT count(*) AS n FROM review_events WHERE id=$1",
            [missed.responseId],
          )
        ).rows[0].n,
      ),
      1,
    );
    assert.equal(
      (
        await call(`/flashcard-sessions/${sid}/answer`, "POST", {
          ...missed,
          result: "known",
        })
      ).status,
      409,
    );
    const known = {
      cardId: second,
      round: 1,
      result: "known",
      responseId: randomUUID(),
      timeZone: "Europe/Prague",
      direction: "en-to-uk",
    };
    session = await sessionOf(
      await call(`/flashcard-sessions/${sid}/answer`, "POST", known),
    );
    assert.equal(session.current, null);
    assert.equal(session.unknown, 1);
    assert.equal(session.known, 1);
    session = await sessionOf(
      await call(`/flashcard-sessions/${sid}/next-round`, "POST", { round: 1 }),
    );
    assert.equal(session.round, 2);
    assert.equal(session.total, 1);
    assert.equal(session.current?.id, first);
    assert.equal(
      (
        await sessionOf(
          await call(`/flashcard-sessions/${sid}/next-round`, "POST", {
            round: 1,
          }),
        )
      ).round,
      2,
    );
    const early = {
      ...missed,
      round: 2,
      result: "known",
      responseId: randomUUID(),
    };
    session = await sessionOf(
      await call(`/flashcard-sessions/${sid}/answer`, "POST", early),
    );
    assert.equal(session.completed, true);
    const progress = (
      await pool.query(
        "SELECT stage,review_count,lapses FROM card_progress WHERE card_id=$1 AND direction='en-to-uk'",
        [first],
      )
    ).rows[0];
    assert.equal(progress.stage, 0);
    assert.equal(progress.review_count, 2);
    assert.equal(progress.lapses, 1);
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM review_events WHERE session_id=$1",
          [sid],
        )
      ).rows[0].n,
      3,
    );
    assert.equal(
      (
        (await call(
          `/flashcard-sessions/active?collectionId=${collectionId}`,
        ).then((r) => r.json())) as { session: null }
      ).session,
      null,
    );
    // Editing a card removes it from active queues without corrupting other entries.
    const nextId = randomUUID();
    await call("/flashcard-sessions", "POST", { ...create, id: nextId });
    const details = (await (
      await call(`/collections/${collectionId}`)
    ).json()) as {
      cards: {
        id: string;
        revision: number;
        english: string;
        ukrainian: string;
        acceptedAnswers: unknown;
        exampleEn: string;
        exampleUk: string;
        note: string;
        tags: string[];
      }[];
    };
    const old = details.cards.find((c) => c.id === first)!;
    assert.equal(
      (
        await call(`/collections/${collectionId}/cards/${first}`, "PUT", {
          english: "changed",
          ukrainian: old.ukrainian,
          acceptedAnswers: old.acceptedAnswers,
          exampleEn: old.exampleEn,
          exampleUk: old.exampleUk,
          note: old.note,
          tags: old.tags,
          revision: old.revision,
          allowDuplicate: false,
        })
      ).status,
      200,
    );
    session = await sessionOf(await call(`/flashcard-sessions/${nextId}`));
    assert.equal(session.total, 1);
    assert.equal(session.current?.id, second);
    const switched = { direction: "uk-to-en", expectedDirection: "en-to-uk" };
    assert.equal(
      (await call(`/flashcard-sessions/${nextId}/direction`, "POST", switched))
        .status,
      200,
    );
    assert.equal(
      (await call(`/flashcard-sessions/${nextId}/direction`, "POST", switched))
        .status,
      200,
    );
    assert.equal(
      (
        await call(`/flashcard-sessions/${nextId}/answer`, "POST", {
          ...known,
          responseId: randomUUID(),
        })
      ).status,
      409,
    );
    const ukAnswer = {
      ...known,
      direction: "uk-to-en",
      responseId: randomUUID(),
    };
    assert.equal(
      (await call(`/flashcard-sessions/${nextId}/answer`, "POST", ukAnswer))
        .status,
      200,
    );
    assert.equal(
      (await call(`/flashcard-sessions/${nextId}/answer`, "POST", ukAnswer))
        .status,
      200,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT review_count FROM card_progress WHERE card_id=$1 AND direction='uk-to-en'",
          [second],
        )
      ).rows[0].review_count,
      1,
    );
    assert.equal(
      (
        await call(`/flashcard-sessions/${nextId}/answer`, "POST", {
          ...known,
          round: 1,
          responseId: randomUUID(),
          timeZone: "Not/A_Zone",
        })
      ).status,
      400,
    );
  },
);
