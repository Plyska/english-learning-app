import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import pg from "pg";
import { migrateDatabase } from "../src/db/migrate.js";
import { activityHistory, getProgress } from "../src/progress/repository.js";
import { app } from "../src/app.js";
import { closeDatabasePool } from "../src/db/pool.js";

test("activity history handles leap days and permits an unfinished current day", () => {
  const data = activityHistory("2024-03-01", [
    { day: "2024-02-29", count: 2 },
    { day: "2024-02-28", count: 1 },
    { day: "2024-02-26", count: 4 },
  ]);
  assert.equal(data.streak, 2);
  assert.equal(data.todayCount, 0);
  assert.deepEqual(
    data.history.slice(-3).map((day) => day.day),
    ["2024-02-28", "2024-02-29", "2024-03-01"],
  );
  assert.equal(
    activityHistory("2024-03-03", [{ day: "2024-02-29", count: 1 }]).streak,
    0,
  );
});
const testUrl = process.env.TEST_DATABASE_URL;
test(
  "progress respects local calendar dates, distinct pairs, deleted cards and direction mastery",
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
    t.after(async () => {
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    });
    const asOf = new Date("2026-03-29T00:30:00.000Z");
    let stats = await getProgress(pool, "Europe/Prague", asOf);
    assert.equal(stats.today, "2026-03-29");
    assert.equal(stats.dailyGoal, 20);
    assert.equal(stats.todayCount, 0);
    assert.equal(stats.streak, 0);
    assert.deepEqual(stats.totals, {
      cards: 0,
      mastered: 0,
      learning: 0,
      newCards: 0,
      due: 0,
    });
    assert.equal(stats.written.total, 0);
    assert.equal(stats.history.length, 30);
    const collection = randomUUID(),
      empty = randomUUID(),
      mastered = randomUUID(),
      learning = randomUUID(),
      fresh = randomUUID(),
      deleted = randomUUID();
    await pool.query(
      "INSERT INTO collections (id,title,enabled_directions,created_at,updated_at) VALUES ($1,'Main',ARRAY['en-to-uk','uk-to-en'],now(),now()),($2,'Empty',ARRAY['en-to-uk'],now(),now())",
      [collection, empty],
    );
    for (const [id, english] of [
      [mastered, "mastered"],
      [learning, "learning"],
      [fresh, "fresh"],
    ])
      await pool.query(
        "INSERT INTO cards (id,collection_id,english,ukrainian,accepted_answers,content_version) VALUES ($1,$2,$3,'тест',$4,1)",
        [
          id,
          collection,
          english,
          JSON.stringify({ english: [], ukrainian: [] }),
        ],
      );
    await pool.query(
      `INSERT INTO card_progress (card_id,direction,stage,due_at,review_count,lapses,content_version) VALUES
   ($1,'en-to-uk',4,'2026-03-28T12:00:00Z',4,0,1),($1,'uk-to-en',5,'2026-03-30T12:00:00Z',5,0,1),
   ($2,'en-to-uk',2,'2026-03-29T00:30:00Z',2,0,1),($2,'uk-to-en',1,'2026-03-28T15:00:00Z',1,0,1)`,
      [mastered, learning],
    );
    async function event(
      card: string,
      direction: string,
      day: string,
      when: string,
      mode: string,
      result: string,
    ) {
      await pool.query(
        `INSERT INTO review_events (id,session_id,card_id,collection_id,direction,mode,result,reviewed_at,local_date,time_zone,duration_ms,schedule_changed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Europe/Prague',0,true)`,
        [
          randomUUID(),
          randomUUID(),
          card,
          collection,
          direction,
          mode,
          result,
          when,
          day,
        ],
      );
    }
    await event(
      mastered,
      "en-to-uk",
      "2026-03-27",
      "2026-03-27T12:00:00Z",
      "review",
      "correct",
    );
    await event(
      deleted,
      "en-to-uk",
      "2026-03-28",
      "2026-03-28T12:00:00Z",
      "written",
      "incorrect",
    );
    await event(
      learning,
      "en-to-uk",
      "2026-03-29",
      "2026-03-29T00:05:00Z",
      "review",
      "correct",
    );
    await event(
      learning,
      "en-to-uk",
      "2026-03-29",
      "2026-03-29T00:06:00Z",
      "review",
      "incorrect",
    );
    await event(
      learning,
      "uk-to-en",
      "2026-03-29",
      "2026-03-29T00:07:00Z",
      "written",
      "correct",
    );
    await event(
      fresh,
      "en-to-uk",
      "2026-03-29",
      "2026-03-29T00:45:00Z",
      "written",
      "correct",
    );
    const active = randomUUID();
    await pool.query(
      "INSERT INTO flashcard_sessions (id,collection_id,direction,mode,scope) VALUES ($1,$2,'en-to-uk','cards','all')",
      [active, collection],
    );
    await pool.query(
      "INSERT INTO flashcard_session_cards (session_id,card_id,direction,round,position) VALUES ($1,$2,'en-to-uk',1,0)",
      [active, fresh],
    );
    stats = await getProgress(pool, "Europe/Prague", asOf);
    assert.equal(stats.todayCount, 2);
    assert.equal(stats.streak, 3);
    assert.deepEqual(stats.totals, {
      cards: 3,
      mastered: 1,
      learning: 1,
      newCards: 1,
      due: 3,
    });
    assert.deepEqual(stats.written, { correct: 1, total: 2 });
    assert.deepEqual(stats.selfRated, { correct: 2, total: 3 });
    assert.equal(stats.activeSession?.id, active);
    assert.equal(stats.activeSession?.remaining, 1);
    const main = stats.collections.find((row) => row.id === collection)!;
    assert.deepEqual(
      [
        main.total,
        main.mastered,
        main.learning,
        main.newCards,
        main.due,
        main.dueDirection,
      ],
      [3, 1, 1, 1, 3, "en-to-uk"],
    );
    const zero = stats.collections.find((row) => row.id === empty)!;
    assert.deepEqual([zero.total, zero.mastered, zero.due], [0, 0, 0]);
    const la = await getProgress(pool, "America/Los_Angeles", asOf);
    assert.equal(la.today, "2026-03-28");
    assert.equal(la.todayCount, 1);
    assert.equal(la.streak, 2);
    // Deletion cascades current progress but not historical review events or daily counts.
    await pool.query("DELETE FROM cards WHERE id=$1", [learning]);
    stats = await getProgress(pool, "Europe/Prague", asOf);
    assert.equal(stats.todayCount, 2);
    assert.equal(stats.totals.cards, 2);
    assert.equal(stats.totals.due, 1);
    assert.deepEqual(stats.written, { correct: 1, total: 2 });
    // The jump to daylight saving time does not skip or duplicate a local calendar day.
    assert.equal(
      (
        await getProgress(
          pool,
          "Europe/Prague",
          new Date("2026-03-29T01:30:00Z"),
        )
      ).today,
      "2026-03-29",
    );
  },
);

test(
  "daily goal API validates, persists and preserves other preferences",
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
    await pool.query(
      "INSERT INTO preferences (id,theme,level,daily_goal,time_zone,default_direction) VALUES (true,'dark','C1',12,'Europe/Paris','both')",
    );
    const previous = process.env.DATABASE_URL,
      url = new URL(testUrl!);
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
    const base = `http://127.0.0.1:${address.port}/api/progress`;
    const request = (body: unknown, origin?: string) =>
      fetch(base + "/goal", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          ...(origin ? { origin } : {}),
        },
        body: JSON.stringify(body),
      });
    assert.equal((await fetch(base + "?timeZone=Nope%2FInvalid")).status, 400);
    assert.equal(
      (
        await request({
          dailyGoal: 0,
          theme: "light",
          timeZone: "Europe/Prague",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          { dailyGoal: 30, theme: "light", timeZone: "Europe/Prague" },
          "https://evil.example",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request({
          dailyGoal: 30,
          theme: "light",
          timeZone: "Europe/Prague",
        })
      ).status,
      200,
    );
    assert.deepEqual(
      (
        await pool.query(
          "SELECT theme,level,daily_goal,time_zone,default_direction FROM preferences",
        )
      ).rows[0],
      {
        theme: "dark",
        level: "C1",
        daily_goal: 30,
        time_zone: "Europe/Paris",
        default_direction: "both",
      },
    );
    const response = await fetch(base + "?timeZone=Europe%2FPrague");
    assert.equal(response.status, 200);
    assert.equal(
      ((await response.json()) as { dailyGoal: number }).dailyGoal,
      30,
    );
  },
);
