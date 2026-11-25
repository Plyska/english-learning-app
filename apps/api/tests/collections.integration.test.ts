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
  "collections API persists cards, guards conflicts and maintains study state",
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
    const scopedUrl = new URL(testUrl!);
    scopedUrl.searchParams.set("options", `-c search_path=${schema}`);
    process.env.DATABASE_URL = scopedUrl.toString();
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
    const base = `http://127.0.0.1:${address.port}/api/collections`;
    const call = (
      path: string,
      method = "GET",
      data?: unknown,
      headers?: Record<string, string>,
    ) =>
      fetch(base + path, {
        method,
        headers: {
          ...(data ? { "content-type": "application/json" } : {}),
          ...headers,
        },
        body: data ? JSON.stringify(data) : undefined,
      });
    const id = randomUUID();
    const cardId = randomUUID();
    const collection = {
      id,
      title: "Music",
      description: "",
      enabledDirections: ["en-to-uk", "uk-to-en"],
    };
    const card = {
      id: cardId,
      english: "Take off",
      ukrainian: "злітати",
      acceptedAnswers: { english: [], ukrainian: [] },
      exampleEn: "",
      exampleUk: "",
      note: "",
      tags: [],
      partOfSpeech: "phrase",
    };
    assert.equal((await call("", "POST", collection)).status, 201);
    assert.equal((await call("", "POST", collection)).status, 200);
    assert.equal(
      (await call("", "POST", { ...collection, title: "Other" })).status,
      409,
    );
    assert.equal((await call(`/${id}/cards`, "POST", card)).status, 201);
    assert.equal((await call(`/${id}/cards`, "POST", card)).status, 200);
    const duplicate = { ...card, id: randomUUID(), english: " TAKE   OFF " };
    const rejected = await call(`/${id}/cards`, "POST", duplicate);
    assert.equal(rejected.status, 409);
    assert.equal(
      ((await rejected.json()) as { code: string }).code,
      "duplicate",
    );
    assert.equal(
      (
        await call(`/${id}/cards`, "POST", {
          ...duplicate,
          allowDuplicate: true,
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await call(`/${id}/cards`, "POST", {
          ...card,
          id: randomUUID(),
          ukrainian: "знімати",
        })
      ).status,
      201,
    );
    assert.equal(
      (await call("?q=%D0%B7%D0%BB%D1%96%D1%82%D0%B0%D1%82%D0%B8")).status,
      200,
    );
    assert.equal(
      ((await (await call("?q=take")).json()) as { collections: unknown[] })
        .collections.length,
      1,
    );
    assert.equal(
      (await call("", "POST", collection, { origin: "https://evil.example" }))
        .status,
      403,
    );
    await pool.query(
      "INSERT INTO card_progress (card_id,direction,stage,review_count,lapses,content_version) VALUES ($1,'en-to-uk',3,2,0,1)",
      [cardId],
    );
    const newId = randomUUID();
    const newSet = {
      id: newId,
      title: "Quizlet lesson",
      cards: [
        { english: "notice", ukrainian: "помічати" },
        { english: "NOTICE", ukrainian: "помічати" },
        { english: "notice", ukrainian: "повідомлення" },
      ],
    };
    assert.equal(
      (
        await call("/import", "POST", {
          ...newSet,
          cards: [{ english: "blank", ukrainian: "" }],
        })
      ).status,
      400,
    );
    assert.equal((await call(`/${newId}`)).status, 404);
    const importAttempts = await Promise.all([
      call("/import", "POST", newSet),
      call("/import", "POST", newSet),
    ]);
    assert.deepEqual(importAttempts.map((r) => r.status).sort(), [200, 201]);
    assert.equal((await (await call(`/${newId}`)).json()).cards.length, 2);
    assert.equal(
      (await call("/import", "POST", { ...newSet, cards: [newSet.cards[0]] }))
        .status,
      409,
    );
    const importedCollection = { ...collection, id: randomUUID() };
    await call("", "POST", importedCollection);
    await call(`/${importedCollection.id}/cards`, "POST", {
      ...card,
      id: randomUUID(),
    });
    const importPath = `/${importedCollection.id}/cards/import`;
    const pairs = [
      { english: "TAKE  OFF", ukrainian: "злітати" },
      { english: "take off", ukrainian: "знімати" },
      { english: "notice", ukrainian: "помічати" },
      { english: "NOTICE", ukrainian: "помічати" },
    ];
    const invalid = await call(importPath, "POST", {
      cards: [pairs[1], { english: "oops", ukrainian: "" }],
    });
    assert.equal(invalid.status, 400);
    const results = await Promise.all([
      call(importPath, "POST", { cards: pairs }),
      call(importPath, "POST", { cards: pairs }),
    ]);
    assert.deepEqual(
      results.map((r) => r.status),
      [200, 200],
    );
    const counts = await Promise.all(
      results.map(
        (r) => r.json() as Promise<{ added: number; skipped: number }>,
      ),
    );
    assert.deepEqual(
      counts.sort((a, b) => a.added - b.added),
      [
        { added: 0, skipped: 4 },
        { added: 2, skipped: 2 },
      ],
    );
    const imported = (await (
      await call(`/${importedCollection.id}`)
    ).json()) as { cards: { english: string; partOfSpeech: string | null }[] };
    assert.equal(imported.cards.length, 3);
    assert.equal(
      imported.cards.find((c) => c.english === "Take off")?.partOfSpeech,
      "phrase",
    );
    const sessionId = randomUUID();
    await pool.query(
      "INSERT INTO study_sessions (id,collection_id,queue,current_index,mode,started_at) VALUES ($1,$2,$3,1,'review',now())",
      [
        sessionId,
        id,
        JSON.stringify([
          { cardId, direction: "en-to-uk" },
          { cardId, direction: "uk-to-en" },
        ]),
      ],
    );
    assert.equal(
      (
        await pool.query("SELECT part_of_speech FROM cards WHERE id=$1", [
          cardId,
        ])
      ).rows[0].part_of_speech,
      "phrase",
    );
    assert.equal(
      (
        await call(`/${id}/cards`, "POST", {
          ...card,
          id: randomUUID(),
          partOfSpeech: "invalid",
        })
      ).status,
      400,
    );
    const updated = {
      ...card,
      note: "context",
      partOfSpeech: "verb",
      revision: 1,
    };
    delete (updated as Partial<typeof updated>).id;
    assert.equal(
      (await call(`/${id}/cards/${cardId}`, "PUT", updated)).status,
      200,
    );
    assert.equal(
      (
        await pool.query("SELECT part_of_speech FROM cards WHERE id=$1", [
          cardId,
        ])
      ).rows[0].part_of_speech,
      "verb",
    );
    assert.equal(
      (
        await pool.query("SELECT * FROM card_progress WHERE card_id=$1", [
          cardId,
        ])
      ).rowCount,
      1,
    );
    assert.equal(
      (await call(`/${id}/cards/${cardId}`, "PUT", updated)).status,
      409,
    );
    const detail = (await (await call(`/${id}`)).json()) as {
      collection: { revision: number };
      cards: unknown[];
    };
    assert.equal(detail.cards.length, 3);
    assert.equal(
      (
        await call(`/${id}`, "PUT", {
          title: "Music",
          description: "",
          enabledDirections: ["en-to-uk"],
          revision: detail.collection.revision,
        })
      ).status,
      200,
    );
    let session = (
      await pool.query(
        "SELECT queue,current_index FROM study_sessions WHERE id=$1",
        [sessionId],
      )
    ).rows[0];
    assert.deepEqual(session.queue, [{ cardId, direction: "en-to-uk" }]);
    assert.equal(session.current_index, 1);
    const legacyUpdate: Partial<typeof updated> = {
      ...updated,
      english: "take flight",
      revision: 2,
    };
    delete legacyUpdate.partOfSpeech;
    assert.equal(
      (await call(`/${id}/cards/${cardId}`, "PUT", legacyUpdate)).status,
      200,
    );
    assert.equal(
      (
        await pool.query("SELECT part_of_speech FROM cards WHERE id=$1", [
          cardId,
        ])
      ).rows[0].part_of_speech,
      "verb",
    );
    assert.equal(
      (
        await pool.query("SELECT * FROM card_progress WHERE card_id=$1", [
          cardId,
        ])
      ).rowCount,
      0,
    );
    session = (
      await pool.query(
        "SELECT queue,current_index FROM study_sessions WHERE id=$1",
        [sessionId],
      )
    ).rows[0];
    assert.deepEqual(session.queue, []);
    assert.equal(session.current_index, 0);
    assert.equal(
      (await call(`/${id}/cards/${cardId}?revision=2`, "DELETE")).status,
      409,
    );
    assert.equal(
      (await call(`/${id}/cards/${cardId}?revision=3`, "DELETE")).status,
      204,
    );
    const after = (await (await call(`/${id}`)).json()) as {
      collection: { revision: number };
    };
    assert.equal(
      (await call(`/${id}?revision=${after.collection.revision}`, "DELETE"))
        .status,
      204,
    );
    assert.equal((await call(`/${id}`)).status, 404);
  },
);
