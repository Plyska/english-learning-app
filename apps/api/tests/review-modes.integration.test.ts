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
  "due selection, written answers, correction and summaries preserve progress",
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
      mode: string;
      scope: string;
      round: number;
      total: number;
      unknown: number;
      completed: boolean;
      endedEarly: boolean;
      current: { id: string } | null;
      summary: { cards: number; mistakes: number; nextDue: string | null };
    };
    const sessionOf = async (r: Response) => {
      assert.equal(r.status, 200, await r.clone().text());
      return ((await r.json()) as { session: Session }).session;
    };
    const dueCollection = randomUUID(),
      dueId = randomUUID(),
      futureId = randomUUID();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,'Due',ARRAY['en-to-uk'],now(),now())",
      [dueCollection],
    );
    const addCard = async (
      collection: string,
      id: string,
      en: string,
      uk: string,
      answers = { english: [] as string[], ukrainian: [] as string[] },
    ) =>
      pool.query(
        "INSERT INTO cards (id,collection_id,english,ukrainian,accepted_answers,content_version) VALUES ($1,$2,$3,$4,$5,1)",
        [id, collection, en, uk, JSON.stringify(answers)],
      );
    await addCard(dueCollection, dueId, "z due", "час");
    await addCard(dueCollection, futureId, "a future", "майбутнє");
    await pool.query(
      "INSERT INTO card_progress (card_id,direction,stage,due_at,review_count,lapses,content_version) VALUES ($1,'en-to-uk',2,now()-interval '1 day',1,0,1),($2,'en-to-uk',2,now()+interval '1 day',1,0,1)",
      [dueId, futureId],
    );
    for (let i = 0; i < 23; i++)
      await addCard(
        dueCollection,
        randomUUID(),
        `new ${String(i).padStart(2, "0")}`,
        `нове ${i}`,
      );
    const dueSession = randomUUID();
    const d = await sessionOf(
      await call("", {
        id: dueSession,
        collectionId: dueCollection,
        direction: "en-to-uk",
        mode: "cards",
        scope: "due",
      }),
    );
    assert.equal(d.total, 21);
    assert.equal(d.current?.id, dueId);
    assert.equal(
      (
        await call("", {
          id: randomUUID(),
          collectionId: dueCollection,
          direction: "en-to-uk",
          mode: "written",
          scope: "all",
        })
      ).status,
      409,
    );
    const changed = await sessionOf(
      await call(`/${dueSession}/direction`, {
        direction: "uk-to-en",
        expectedDirection: "en-to-uk",
      }),
    );
    assert.equal(changed.total, 20);
    const remaining = await pool.query(
      "SELECT card_id FROM flashcard_session_cards WHERE session_id=$1 AND round=1",
      [dueSession],
    );
    assert.equal(remaining.rows.length, 20);
    const ended = await sessionOf(await call(`/${dueSession}/finish`, {}));
    assert.equal(ended.completed, true);
    assert.equal(ended.endedEarly, true);
    assert.equal(ended.summary.cards, 0);
    const onlyFuture = randomUUID();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,'Future',ARRAY['en-to-uk'],now(),now())",
      [onlyFuture],
    );
    const futureCard = randomUUID();
    await addCard(onlyFuture, futureCard, "tomorrow", "завтра");
    await pool.query(
      "INSERT INTO card_progress (card_id,direction,stage,due_at,review_count,lapses,content_version) VALUES ($1,'en-to-uk',1,now()+interval '1 day',1,0,1)",
      [futureCard],
    );
    assert.equal(
      (
        await call("", {
          id: randomUUID(),
          collectionId: onlyFuture,
          direction: "en-to-uk",
          mode: "cards",
          scope: "due",
        })
      ).status,
      409,
    );
    const col = randomUUID(),
      first = randomUUID(),
      second = randomUUID(),
      sid = randomUUID();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,'Write',ARRAY['en-to-uk'],now(),now())",
      [col],
    );
    await addCard(col, first, "ball", "м'яч", {
      english: [],
      ukrainian: ["куля"],
    });
    await addCard(col, second, "recall", "пригадувати", {
      english: [],
      ukrainian: ["згадувати"],
    });
    let s = await sessionOf(
      await call("", {
        id: sid,
        collectionId: col,
        direction: "en-to-uk",
        mode: "written",
        scope: "all",
      }),
    );
    assert.equal(s.current?.id, first);
    const baseAnswer = { cardId: first, round: 1, direction: "en-to-uk" };
    let r = await call(`/${sid}/check`, {
      ...baseAnswer,
      answerText: "  М’ЯЧ  ",
    });
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as { correct: boolean }).correct, true);
    r = await call(`/${sid}/check`, { ...baseAnswer, answerText: "куля" });
    assert.equal(((await r.json()) as { correct: boolean }).correct, true);
    r = await call(`/${sid}/check`, { ...baseAnswer, answerText: "м'ячик" });
    assert.equal(((await r.json()) as { correct: boolean }).correct, false);
    assert.equal(
      (
        await pool.query("SELECT * FROM card_progress WHERE card_id=$1", [
          first,
        ])
      ).rowCount,
      0,
    );
    const override = {
      ...baseAnswer,
      answerText: "м'ячик",
      responseId: randomUUID(),
      timeZone: "Europe/Prague",
      overrideCorrect: true,
      saveAlternative: true,
    };
    s = await sessionOf(await call(`/${sid}/written-answer`, override));
    assert.equal(s.current?.id, second);
    await sessionOf(await call(`/${sid}/written-answer`, override));
    assert.equal(
      (
        await call(`/${sid}/written-answer`, {
          ...override,
          saveAlternative: false,
        })
      ).status,
      409,
    );
    let stored = (
      await pool.query(
        "SELECT accepted_answers,revision,content_version FROM cards WHERE id=$1",
        [first],
      )
    ).rows[0];
    assert.deepEqual(stored.accepted_answers.ukrainian, ["куля", "м'ячик"]);
    assert.equal(stored.revision, 2);
    assert.equal(stored.content_version, 1);
    const incorrect = {
      cardId: second,
      round: 1,
      direction: "en-to-uk",
      answerText: "пригадуват",
      responseId: randomUUID(),
      timeZone: "Europe/Prague",
      overrideCorrect: false,
      saveAlternative: false,
    };
    s = await sessionOf(await call(`/${sid}/written-answer`, incorrect));
    assert.equal(s.current, null);
    assert.equal(s.unknown, 1);
    s = await sessionOf(await call(`/${sid}/next-round`, { round: 1 }));
    assert.equal(s.round, 2);
    assert.equal(s.current?.id, second);
    const correct = {
      ...incorrect,
      round: 2,
      answerText: "ЗГАДУВАТИ",
      responseId: randomUUID(),
    };
    s = await sessionOf(await call(`/${sid}/written-answer`, correct));
    assert.equal(s.completed, true);
    assert.equal(s.summary.cards, 2);
    assert.equal(s.summary.mistakes, 1);
    assert.ok(s.summary.nextDue);
    stored = (
      await pool.query(
        "SELECT stage,review_count FROM card_progress WHERE card_id=$1 AND direction='en-to-uk'",
        [second],
      )
    ).rows[0];
    assert.equal(stored.stage, 0);
    assert.equal(stored.review_count, 2);
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM review_events WHERE session_id=$1 AND mode='written'",
          [sid],
        )
      ).rows[0].n,
      3,
    );
  },
);
