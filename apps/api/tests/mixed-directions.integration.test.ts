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
  "mixed sessions track both directions independently and retry only missed pairs",
  { skip: !testUrl },
  async (t) => {
    const schema = "test_" + randomBytes(8).toString("hex"),
      admin = new pg.Pool({ connectionString: testUrl });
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
    const base = `http://127.0.0.1:${address.port}/api/flashcard-sessions`;
    const call = (path: string, body?: unknown) =>
      fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: body ? { "content-type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    type Session = {
      id: string;
      direction: string;
      directionMode: string;
      round: number;
      total: number;
      known: number;
      unknown: number;
      completed: boolean;
      current: { id: string; direction: string } | null;
      summary: { cards: number; mistakes: number };
    };
    const read = async (r: Response) => {
      assert.equal(r.status, 200, await r.clone().text());
      return ((await r.json()) as { session: Session }).session;
    };
    const collection = randomUUID(),
      first = randomUUID(),
      second = randomUUID(),
      sid = randomUUID();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,'Mixed',ARRAY['en-to-uk','uk-to-en'],now(),now())",
      [collection],
    );
    const add = async (id: string, en: string, uk: string) =>
      pool.query(
        "INSERT INTO cards (id,collection_id,english,ukrainian,accepted_answers,content_version) VALUES ($1,$2,$3,$4,$5,1)",
        [
          id,
          collection,
          en,
          uk,
          JSON.stringify({ english: [], ukrainian: [] }),
        ],
      );
    await add(first, "alpha", "альфа");
    await add(second, "bravo", "браво");
    let session = await read(
      await call("", {
        id: sid,
        collectionId: collection,
        direction: "en-to-uk",
        mode: "cards",
        scope: "all",
      }),
    );
    assert.deepEqual(session.current, {
      id: first,
      direction: "en-to-uk",
      english: "alpha",
      ukrainian: "альфа",
      exampleEn: "",
      exampleUk: "",
      note: "",
      contentVersion: 1,
    });
    const en = {
      cardId: first,
      round: 1,
      direction: "en-to-uk",
      result: "known",
      responseId: randomUUID(),
      timeZone: "Europe/Prague",
    };
    session = await read(await call(`/${sid}/answer`, en));
    assert.equal(session.known, 1);
    const mixed = {
      direction: "en-to-uk",
      expectedDirection: "en-to-uk",
      directionMode: "mixed",
      expectedMode: "single",
    };
    session = await read(await call(`/${sid}/direction`, mixed));
    assert.equal(session.total, 4);
    assert.equal(session.directionMode, "mixed");
    assert.equal(session.current?.id, first);
    assert.equal(session.current?.direction, "uk-to-en");
    await read(await call(`/${sid}/direction`, mixed));
    await read(await call(`/${sid}/answer`, en));
    assert.equal(
      (await call(`/${sid}/answer`, { ...en, responseId: randomUUID() }))
        .status,
      409,
    );
    const uk = {
      ...en,
      direction: "uk-to-en",
      result: "unknown",
      responseId: randomUUID(),
    };
    session = await read(await call(`/${sid}/answer`, uk));
    assert.equal(session.current?.id, second);
    assert.equal(session.current?.direction, "en-to-uk");
    session = await read(
      await call(`/${sid}/answer`, {
        ...en,
        cardId: second,
        responseId: randomUUID(),
      }),
    );
    assert.equal(session.current?.id, second);
    assert.equal(session.current?.direction, "uk-to-en");
    session = await read(
      await call(`/${sid}/answer`, {
        ...uk,
        cardId: second,
        responseId: randomUUID(),
      }),
    );
    assert.equal(session.current, null);
    assert.equal(session.unknown, 2);
    session = await read(await call(`/${sid}/next-round`, { round: 1 }));
    assert.equal(session.total, 2);
    assert.equal(session.current?.id, first);
    assert.equal(session.current?.direction, "uk-to-en");
    session = await read(
      await call(`/${sid}/answer`, {
        ...uk,
        round: 2,
        result: "known",
        responseId: randomUUID(),
      }),
    );
    assert.equal(session.current?.id, second);
    assert.equal(session.current?.direction, "uk-to-en");
    session = await read(
      await call(`/${sid}/answer`, {
        ...uk,
        cardId: second,
        round: 2,
        result: "known",
        responseId: randomUUID(),
      }),
    );
    assert.equal(session.completed, true);
    assert.deepEqual([session.summary.cards, session.summary.mistakes], [2, 2]);
    const progress = (
      await pool.query(
        "SELECT direction,stage,review_count FROM card_progress WHERE card_id=$1 ORDER BY direction",
        [first],
      )
    ).rows;
    assert.deepEqual(progress, [
      { direction: "en-to-uk", stage: 1, review_count: 1 },
      { direction: "uk-to-en", stage: 0, review_count: 2 },
    ]);
    const writtenId = randomUUID();
    session = await read(
      await call("", {
        id: writtenId,
        collectionId: collection,
        direction: "en-to-uk",
        mode: "written",
        scope: "all",
      }),
    );
    assert.equal(session.current?.direction, "en-to-uk");
    session = await read(await call(`/${writtenId}/direction`, mixed));
    assert.equal(session.current?.direction, "en-to-uk");
    const written = {
      cardId: first,
      round: 1,
      direction: "en-to-uk",
      answerText: "альфа",
      responseId: randomUUID(),
      timeZone: "Europe/Prague",
      overrideCorrect: false,
      saveAlternative: false,
    };
    let preview = await call(`/${writtenId}/check`, {
      cardId: first,
      round: 1,
      direction: "en-to-uk",
      answerText: "альфа",
    });
    assert.equal(
      ((await preview.json()) as { correct: boolean }).correct,
      true,
    );
    session = await read(await call(`/${writtenId}/written-answer`, written));
    assert.equal(session.current?.id, first);
    assert.equal(session.current?.direction, "uk-to-en");
    preview = await call(`/${writtenId}/check`, {
      cardId: first,
      round: 1,
      direction: "uk-to-en",
      answerText: "alpha",
    });
    assert.equal(
      ((await preview.json()) as { correct: boolean }).correct,
      true,
    );
    session = await read(
      await call(`/${writtenId}/written-answer`, {
        ...written,
        direction: "uk-to-en",
        answerText: "alpha",
        responseId: randomUUID(),
      }),
    );
    assert.equal(session.current?.id, second);
    assert.equal(session.current?.direction, "en-to-uk");
    const single = {
      direction: "uk-to-en",
      expectedDirection: "en-to-uk",
      directionMode: "single",
      expectedMode: "mixed",
    };
    session = await read(await call(`/${writtenId}/direction`, single));
    assert.equal(session.directionMode, "single");
    assert.equal(session.current?.id, second);
    assert.equal(session.current?.direction, "uk-to-en");
    await read(await call(`/${writtenId}/finish`, {}));
    const retryId = randomUUID();
    await read(
      await call("", {
        id: retryId,
        collectionId: collection,
        direction: "en-to-uk",
        mode: "cards",
        scope: "all",
      }),
    );
    await read(
      await call(`/${retryId}/answer`, { ...en, responseId: randomUUID() }),
    );
    await read(
      await call(`/${retryId}/answer`, {
        ...en,
        cardId: second,
        result: "unknown",
        responseId: randomUUID(),
      }),
    );
    session = await read(await call(`/${retryId}/next-round`, { round: 1 }));
    assert.equal(session.current?.id, second);
    session = await read(await call(`/${retryId}/direction`, mixed));
    assert.equal(session.total, 2);
    assert.equal(session.current?.id, second);
    const queued = await pool.query(
      "SELECT DISTINCT card_id FROM flashcard_session_cards WHERE session_id=$1 AND round=2",
      [retryId],
    );
    assert.deepEqual(queued.rows, [{ card_id: second }]);
  },
);
