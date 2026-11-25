import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import pg from "pg";
import { app } from "../src/app.js";
import { closeDatabasePool } from "../src/db/pool.js";
import { migrateDatabase } from "../src/db/migrate.js";

const testUrl = process.env.TEST_DATABASE_URL;
test(
  "song library stores drafts, preserves analyses and prevents stale highlights",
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
    const root = `http://127.0.0.1:${address.port}/api`,
      base = root + "/song-library";
    const call = (
      path: string,
      method = "GET",
      body?: unknown,
      origin?: string,
    ) =>
      fetch(base + path, {
        method,
        headers: {
          ...(body ? { "content-type": "application/json" } : {}),
          ...(origin ? { origin } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    type Song = {
      id: string;
      title: string;
      artist: string;
      spotifyUrl: string | null;
      lyrics: string;
      lyricsHash: string;
      revision: number;
      analysis: null | { id: string; stale: boolean; available: boolean };
    };
    const readSong = async (response: Response) =>
      ((await response.json()) as { song: Song }).song;
    const track = "https://open.spotify.com/track/6rqhFgbbKwnb9MLmUQDhG6";
    const blank = {
      id: randomUUID(),
      title: "",
      artist: "",
      spotifyUrl: null,
      lyrics: " \n ",
    };
    assert.equal((await call("", "POST", blank)).status, 400);
    for (const url of [
      "https://open.spotify.com.evil.test/track/6rqhFgbbKwnb9MLmUQDhG6",
      "https://open.spotify.com/album/6rqhFgbbKwnb9MLmUQDhG6",
      "javascript:alert(1)",
    ])
      assert.equal(
        (await call("", "POST", { ...blank, spotifyUrl: url })).status,
        400,
      );
    assert.equal(
      (
        await call(
          "",
          "POST",
          { ...blank, spotifyUrl: track },
          "https://evil.test",
        )
      ).status,
      403,
    );
    const draft = {
      id: randomUUID(),
      title: "Track",
      artist: "Artist",
      spotifyUrl:
        "https://open.spotify.com/intl-en/track/6rqhFgbbKwnb9MLmUQDhG6?si=abc",
      lyrics: "",
    };
    const draftResponse = await call("", "POST", draft);
    assert.equal(draftResponse.status, 201);
    let draftSong = await readSong(draftResponse);
    assert.equal(draftSong.spotifyUrl, track);
    assert.equal(draftSong.lyrics, "");
    assert.equal(draftSong.analysis, null);
    const id = randomUUID(),
      lyrics = "Hold on\nKeep going\n",
      input = { id, title: "", artist: "", spotifyUrl: null, lyrics };
    const attempts = await Promise.all([
      call("", "POST", input),
      call("", "POST", input),
    ]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 201]);
    const song = await readSong(attempts[0]);
    assert.equal(song.lyrics, lyrics);
    assert.equal(
      (await call("", "POST", { ...input, lyrics: "different" })).status,
      409,
    );
    assert.equal(
      ((await (await call("?q=Artist")).json()) as { songs: Song[] }).songs
        .length,
      1,
    );
    const analysis = {
      summaryUk: "Підтримка",
      vocabulary: [
        {
          expression: "Hold on",
          quote: "Hold on",
          meaningUk: "тримайся",
          explanationUk: "підтримка",
          exampleEn: "Hold on to hope.",
        },
      ],
      grammar: [],
      subtext: [],
    };
    const payload = {
      requestId: randomUUID(),
      lyrics,
      lyricsHash: song.lyricsHash,
      mode: "deep",
      result: { model: "test", analysis, rejectedQuotes: 0 },
    };
    const saves = await Promise.all([
      call(`/${id}/analyses`, "POST", payload),
      call(`/${id}/analyses`, "POST", payload),
    ]);
    assert.deepEqual(saves.map((r) => r.status).sort(), [200, 201]);
    assert.equal(
      (await pool.query("SELECT id FROM song_analyses WHERE song_id=$1", [id]))
        .rowCount,
      1,
    );
    const firstList = (await (await call(`/${id}/analyses`)).json()) as {
      analyses: {
        id: string;
        mode: string;
        stale: boolean;
        available: boolean;
      }[];
    };
    assert.deepEqual(
      firstList.analyses.map(({ id, mode, stale, available }) => ({
        id,
        mode,
        stale,
        available,
      })),
      [{ id: payload.requestId, mode: "deep", stale: false, available: true }],
    );
    assert.equal((await call(`/${randomUUID()}/analyses`)).status, 404);
    let loaded = await readSong(await call(`/${id}`));
    assert.equal(loaded.analysis?.stale, false);
    assert.equal(loaded.analysis?.id, payload.requestId);
    const metadata = {
      title: "My title",
      artist: "Singer",
      spotifyUrl: null,
      lyrics,
      revision: loaded.revision,
    };
    let updated = await call(`/${id}`, "PUT", metadata);
    assert.equal(updated.status, 200);
    loaded = await readSong(updated);
    assert.equal(loaded.analysis?.stale, false);
    assert.equal(loaded.lyricsHash, song.lyricsHash);
    assert.equal((await call(`/${id}`, "PUT", metadata)).status, 200);
    assert.equal(
      (await call(`/${id}`, "PUT", { ...metadata, title: "Other" })).status,
      409,
    );
    const changed = "Different line\n";
    updated = await call(`/${id}`, "PUT", {
      ...metadata,
      lyrics: changed,
      revision: loaded.revision,
    });
    assert.equal(updated.status, 200);
    loaded = await readSong(updated);
    assert.equal(loaded.lyrics, changed);
    assert.equal(loaded.analysis?.stale, true);
    assert.equal(loaded.analysis?.available, true);
    assert.notEqual(loaded.lyricsHash, song.lyricsHash);
    const old = (await (await call(`/${id}/analyses/latest`)).json()) as {
      analysis: { lyrics: string; stale: boolean };
    };
    assert.equal(old.analysis.lyrics, lyrics);
    assert.equal(old.analysis.stale, true);
    const oldLegacy = (await (await fetch(root + `/songs/${id}`)).json()) as {
      song: { lyrics: string };
    };
    assert.equal(oldLegacy.song.lyrics, lyrics);
    assert.equal((await call(`/${id}/analyses`, "POST", payload)).status, 200);
    assert.equal(
      (
        await call(`/${id}/analyses`, "POST", {
          ...payload,
          requestId: randomUUID(),
        })
      ).status,
      409,
    );
    const invalid = {
      ...payload,
      requestId: randomUUID(),
      lyrics: changed,
      lyricsHash: loaded.lyricsHash,
    };
    assert.equal((await call(`/${id}/analyses`, "POST", invalid)).status, 400);
    const second = {
      ...invalid,
      mode: "standard",
      result: { ...payload.result, analysis: { ...analysis, vocabulary: [] } },
    };
    assert.equal((await call(`/${id}/analyses`, "POST", second)).status, 201);
    loaded = await readSong(await call(`/${id}`));
    assert.equal(loaded.analysis?.stale, false);
    assert.equal(
      (await pool.query("SELECT id FROM song_analyses WHERE song_id=$1", [id]))
        .rowCount,
      2,
    );
    const versions = (await (await call(`/${id}/analyses`)).json()) as {
      analyses: {
        id: string;
        mode: string;
        stale: boolean;
        available: boolean;
      }[];
    };
    assert.equal(versions.analyses.length, 2);
    assert.deepEqual(
      versions.analyses.map(({ id, mode, stale, available }) => ({
        id,
        mode,
        stale,
        available,
      })),
      [
        {
          id: second.requestId,
          mode: "standard",
          stale: false,
          available: true,
        },
        { id: payload.requestId, mode: "deep", stale: true, available: true },
      ],
    );
    const previousAnalysis = (await (
      await call(`/${id}/analyses/${payload.requestId}`)
    ).json()) as { analysis: { lyrics: string; stale: boolean } };
    assert.equal(previousAnalysis.analysis.lyrics, lyrics);
    assert.equal(previousAnalysis.analysis.stale, true);
    const addLyrics = await call(`/${draft.id}`, "PUT", {
      title: draft.title,
      artist: draft.artist,
      spotifyUrl: draftSong.spotifyUrl,
      lyrics: "New text\n",
      revision: draftSong.revision,
    });
    assert.equal(addLyrics.status, 200);
    draftSong = await readSong(addLyrics);
    assert.equal(draftSong.lyrics, "New text\n");

    const racingId = randomUUID();
    const racingInput = {
      id: racingId,
      title: "Race",
      artist: "",
      spotifyUrl: null,
      lyrics,
    };
    const racingSong = await readSong(await call("", "POST", racingInput));
    const racingAnalysis = {
      ...payload,
      requestId: randomUUID(),
      lyricsHash: racingSong.lyricsHash,
    };
    const [editResult, analysisResult] = await Promise.all([
      call(`/${racingId}`, "PUT", {
        title: "Race",
        artist: "",
        spotifyUrl: null,
        lyrics: changed,
        revision: racingSong.revision,
      }),
      call(`/${racingId}/analyses`, "POST", racingAnalysis),
    ]);
    assert.equal(editResult.status, 200);
    assert.ok([201, 409].includes(analysisResult.status));
    const finalSong = await readSong(await call(`/${racingId}`));
    assert.equal(finalSong.lyrics, changed);
    if (analysisResult.status === 201) {
      assert.equal(finalSong.analysis?.stale, true);
      const snapshot = (await (
        await call(`/${racingId}/analyses/latest`)
      ).json()) as { analysis: { lyrics: string } };
      assert.equal(snapshot.analysis.lyrics, lyrics);
    } else assert.equal(finalSong.analysis, null);
  },
);
