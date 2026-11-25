import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { test } from "node:test";
import express from "express";
import {
  AnalysisError,
  createSongAnalyzer,
  retryAfterSeconds,
} from "../src/song-analysis.js";
import { createSongAnalysisRouter } from "../src/song-analysis/routes.js";
import { app } from "../src/app.js";

const lyrics = "We swept it under the rug";
const valid = {
  summaryUk: "Короткий зміст",
  vocabulary: [
    {
      expression: "swept",
      quote: "swept it under the rug",
      meaningUk: "приховати",
      explanationUk: "У контексті",
      exampleEn: "Don't sweep it under the rug.",
    },
    {
      expression: "invented",
      quote: "not in text",
      meaningUk: "хибна",
      explanationUk: "",
      exampleEn: "",
    },
  ],
  grammar: [],
  subtext: [],
};
const text = JSON.stringify(valid);

test("analysis checks structure and keeps only exact quotes, with the chosen server model", async () => {
  const seen: string[] = [];
  const analyze = createSongAnalyzer({
    provider: async ({ model, lyrics: input }) => {
      seen.push(model);
      assert.equal(input, lyrics);
      return { text };
    },
  });
  const result = await analyze(lyrics, "deep");
  assert.equal(result.model, process.env.GEMINI_DEEP_MODEL || "gemini-4-argon");
  assert.deepEqual(seen, [result.model]);
  assert.equal(result.analysis.vocabulary.length, 1);
  assert.equal(result.rejectedQuotes, 1);
  assert.equal(result.promptVersion, "b2-song-analysis-v2");
});

test("refusal, malformed JSON and invalid schema are not retried", async () => {
  for (const value of [
    undefined,
    "not json",
    JSON.stringify({ summaryUk: "incomplete" }),
  ]) {
    let calls = 0;
    const analyze = createSongAnalyzer({
      provider: async () => {
        calls++;
        return { text: value };
      },
    });
    await assert.rejects(
      analyze(lyrics),
      (error: unknown) =>
        error instanceof AnalysisError && error.code === "invalid_response",
    );
    assert.equal(calls, 1);
  }
});

test("only transient errors get at most one retry", async () => {
  for (const status of [400, 403, 500, 503]) {
    let calls = 0;
    const analyze = createSongAnalyzer({
      retryDelayMs: 1,
      provider: async () => {
        calls++;
        throw { status };
      },
    });
    await assert.rejects(
      analyze(lyrics),
      (error: unknown) =>
        error instanceof AnalysisError && error.code === "provider",
    );
    assert.equal(calls, status >= 500 ? 2 : 1);
  }
});

test("429 respects Retry-After and does not retry without a usable delay", async () => {
  let calls = 0;
  const retried = createSongAnalyzer({
    timeoutMs: 1000,
    provider: async () => {
      calls++;
      if (calls === 1) throw new AnalysisError("rate_limited", 0);
      return { text };
    },
  });
  await retried(lyrics);
  assert.equal(calls, 2);
  for (const seconds of [undefined, 2]) {
    calls = 0;
    const limited = createSongAnalyzer({
      timeoutMs: 100,
      provider: async () => {
        calls++;
        throw new AnalysisError("rate_limited", seconds);
      },
    });
    await assert.rejects(
      limited(lyrics),
      (error: unknown) =>
        error instanceof AnalysisError &&
        error.code === "rate_limited" &&
        error.retryAfterSeconds === seconds,
    );
    assert.equal(calls, 1);
  }
  assert.equal(retryAfterSeconds("2"), 2);
  assert.equal(
    retryAfterSeconds(
      "Wed, 21 Oct 2015 07:28:00 GMT",
      Date.parse("Wed, 21 Oct 2015 07:27:58 GMT"),
    ),
    2,
  );
  assert.equal(retryAfterSeconds("bad"), undefined);
});

test("total timeout and cancellation stop waiting for the provider", async () => {
  const never = () => new Promise<{ text?: string }>(() => {});
  const analyze = createSongAnalyzer({ timeoutMs: 20, provider: never });
  await assert.rejects(
    analyze(lyrics),
    (error: unknown) =>
      error instanceof AnalysisError && error.code === "timeout",
  );
  const controller = new AbortController();
  const pending = analyze(lyrics, "standard", controller.signal);
  controller.abort();
  await assert.rejects(
    pending,
    (error: unknown) =>
      error instanceof AnalysisError && error.code === "cancelled",
  );
  let calls = 0;
  const preAborted = createSongAnalyzer({
    provider: async () => {
      calls++;
      return { text };
    },
  });
  await assert.rejects(preAborted(lyrics, "standard", controller.signal));
  assert.equal(calls, 0);
});

async function listen(serverApp: express.Express) {
  const server = serverApp.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
const post = (
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

test("endpoint validates input, origin, server-owned options and frequency", async (t) => {
  let calls = 0;
  const fake = createSongAnalyzer({
    provider: async () => {
      calls++;
      return { text };
    },
  });
  const serverApp = express();
  serverApp.use(express.json());
  serverApp.use(
    "/analysis",
    createSongAnalysisRouter({
      analyze: fake,
      hasKey: () => true,
      maxRequests: 1,
    }),
  );
  const server = await listen(serverApp);
  t.after(server.close);
  const url = server.url + "/analysis";
  assert.equal(
    (await post(url, { lyrics, model: "client model" })).status,
    400,
  );
  assert.equal(
    (await post(url, { lyrics, systemInstruction: "override" })).status,
    400,
  );
  assert.equal((await post(url, { lyrics: " ".repeat(3) })).status, 400);
  assert.equal((await post(url, { lyrics: "x".repeat(20001) })).status, 400);
  assert.equal(
    (await post(url, { lyrics }, { origin: "https://evil.example" })).status,
    403,
  );
  assert.equal(calls, 0);
  assert.equal((await post(url, { lyrics, mode: "standard" })).status, 200);
  const limited = await post(url, { lyrics });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
  assert.equal(calls, 1);
});

test("endpoint limits simultaneous requests and maps provider errors", async (t) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let called!: () => void;
  const started = new Promise<void>((resolve) => {
    called = resolve;
  });
  const fake = createSongAnalyzer({
    provider: async () => {
      called();
      await gate;
      return { text };
    },
  });
  const serverApp = express();
  serverApp.use(express.json());
  serverApp.use(
    "/analysis",
    createSongAnalysisRouter({
      analyze: fake,
      hasKey: () => true,
      maxConcurrent: 1,
    }),
  );
  const server = await listen(serverApp);
  t.after(server.close);
  const first = post(server.url + "/analysis", { lyrics });
  await started;
  const second = await post(server.url + "/analysis", { lyrics });
  assert.equal(second.status, 429);
  assert.equal(
    ((await second.json()) as { code: string }).code,
    "concurrency_limit",
  );
  release();
  assert.equal((await first).status, 200);
});

test("missing key and malicious Host are rejected before analysis", async (t) => {
  const isolated = express();
  isolated.use(express.json());
  isolated.use("/analysis", createSongAnalysisRouter({ hasKey: () => false }));
  const server = await listen(isolated);
  t.after(server.close);
  assert.equal((await post(server.url + "/analysis", { lyrics })).status, 503);
  const real = await listen(app);
  t.after(real.close);
  const hostStatus = await new Promise<number | undefined>(
    (resolve, reject) => {
      const request = httpRequest(
        real.url + "/api/health",
        { headers: { host: "evil.example" } },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      request.on("error", reject);
      request.end();
    },
  );
  assert.equal(hostStatus, 403);
});

test("endpoint returns safe error codes without exposing provider details", async (t) => {
  let error: unknown = new AnalysisError("rate_limited", 7);
  const serverApp = express();
  serverApp.use(express.json());
  serverApp.use(
    "/analysis",
    createSongAnalysisRouter({
      hasKey: () => true,
      analyze: async () => {
        throw error;
      },
    }),
  );
  const server = await listen(serverApp);
  t.after(server.close);
  const url = server.url + "/analysis";
  const limited = await post(url, { lyrics });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "7");
  assert.equal(
    ((await limited.json()) as { code: string }).code,
    "rate_limited",
  );
  error = new AnalysisError("timeout");
  const timedOut = await post(url, { lyrics });
  assert.equal(timedOut.status, 504);
  assert.equal(((await timedOut.json()) as { code: string }).code, "timeout");
  error = new Error("secret from provider");
  const failed = await post(url, { lyrics });
  assert.equal(failed.status, 502);
  const body = await failed.text();
  assert.ok(!body.includes("secret from provider"));
  assert.ok(!body.includes(lyrics));
});
