// Makes two real Gemini requests. Run explicitly; this can incur provider charges.
import { once } from "node:events";
import { app } from "../src/app.js";

if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is missing");
const cases = [
  {
    mode: "standard",
    lyrics:
      "The train is late again, what a perfect day.\nI laugh and watch the rain roll down the pane.",
  },
  {
    mode: "deep",
    lyrics:
      "I swept the truth beneath the rug.\nNow silence fills the room we used to trust.",
  },
] as const;
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Server address unavailable");
  for (const sample of cases) {
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/song-analyses`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sample),
      },
    );
    const data = (await response.json()) as {
      code?: string;
      model?: string;
      rejectedQuotes?: number;
      analysis?: {
        vocabulary: unknown[];
        grammar: unknown[];
        subtext: unknown[];
      };
    };
    if (!response.ok || !data.analysis) {
      console.error(
        JSON.stringify({
          mode: sample.mode,
          status: response.status,
          code: data.code ?? "unknown",
        }),
      );
      process.exitCode = 1;
      continue;
    }
    console.log(
      JSON.stringify({
        mode: sample.mode,
        status: response.status,
        model: data.model,
        rejectedQuotes: data.rejectedQuotes,
        vocabulary: data.analysis.vocabulary.length,
        grammar: data.analysis.grammar.length,
        subtext: data.analysis.subtext.length,
      }),
    );
  }
} finally {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}
