import { readFile, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
  analysisMaxOutputTokens,
  analysisPromptVersion,
  analysisSchema,
  analysisSystemInstruction,
  analysisTimeoutMs,
} from "../src/song-analysis.js";

type Sample = { id: string; text: string; expected: string };
const samples = JSON.parse(
  await readFile("evaluations/b2-cases.json", "utf8"),
) as Sample[];
if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is missing");
const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const models = {
  standard: process.env.GEMINI_ANALYSIS_MODEL || "gemini-3.8-flash",
  deep: process.env.GEMINI_DEEP_MODEL || "gemini-4-argon",
  chat: process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite",
};

async function runAnalysis(sample: Sample, model: string) {
  const start = performance.now();
  try {
    const response = await client.models.generateContent({
      model,
      contents: sample.text,
      config: {
        systemInstruction: analysisSystemInstruction,
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(analysisSchema),
        maxOutputTokens: analysisMaxOutputTokens,
        abortSignal: AbortSignal.timeout(analysisTimeoutMs),
      },
    });
    if (!response.text) throw new Error("Empty response");
    const analysis = analysisSchema.parse(JSON.parse(response.text));
    const quotes = [
      ...analysis.vocabulary,
      ...analysis.grammar,
      ...analysis.subtext,
    ].map((item) => item.quote);
    return {
      id: sample.id,
      model,
      status: "ok",
      durationMs: Math.round(performance.now() - start),
      usage: response.usageMetadata,
      invalidQuotes: quotes.filter(
        (quote) => !quote || !sample.text.includes(quote),
      ),
      analysis,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 600) : "Unknown error";
    return {
      id: sample.id,
      model,
      status: "error",
      durationMs: Math.round(performance.now() - start),
      error: message,
    };
  }
}

const results = [];
if (process.argv.includes("--compare-pro")) {
  const model = "gemini-3.1-pro-preview";
  for (const id of ["contractions", "irony", "slang-register"]) {
    const sample = samples.find((entry) => entry.id === id);
    if (!sample) throw new Error("Missing sample " + id);
    const result = await runAnalysis(sample, model);
    results.push(result);
    console.log(id, model, result.status, result.durationMs + "ms");
  }
  await writeFile(
    "evaluations/b2-pro-comparison.json",
    JSON.stringify(
      {
        evaluatedAt: new Date().toISOString(),
        promptVersion: analysisPromptVersion,
        model,
        results,
      },
      null,
      2,
    ) + "\n",
  );
  if (results.some((result) => result.status !== "ok")) process.exitCode = 1;
} else {
  for (const sample of samples) {
    const result = await runAnalysis(sample, models.standard);
    results.push(result);
    console.log(sample.id, "standard", result.status, result.durationMs + "ms");
  }
  for (const id of ["contractions", "irony", "slang-register"]) {
    const sample = samples.find((entry) => entry.id === id);
    if (!sample) throw new Error("Missing sample " + id);
    const result = await runAnalysis(sample, models.deep);
    results.push(result);
    console.log(id, "deep", result.status, result.durationMs + "ms");
  }

  const chatStart = performance.now();
  let chat: { status: string; [key: string]: unknown };
  try {
    const response = await client.models.generateContent({
      model: models.chat,
      contents:
        "Поясни українською, що означає outta у «my phone ran outta charge». Потім виправ моє речення «My phone run outta charges yesterday» і поясни виправлення.",
      config: {
        systemInstruction:
          "Ти викладач англійської для українця рівня B2+. Відповідай українською, пояснюй регістр і виправлення.",
        abortSignal: AbortSignal.timeout(60000),
      },
    });
    chat = {
      model: models.chat,
      status: "ok",
      durationMs: Math.round(performance.now() - chatStart),
      usage: response.usageMetadata,
      text: response.text,
    };
    console.log("chat", "ok");
  } catch (error) {
    chat = {
      model: models.chat,
      status: "error",
      durationMs: Math.round(performance.now() - chatStart),
      error:
        error instanceof Error ? error.message.slice(0, 600) : "Unknown error",
    };
    console.log("chat", "error");
  }
  await writeFile(
    "evaluations/b2-results.json",
    JSON.stringify(
      {
        evaluatedAt: new Date().toISOString(),
        promptVersion: analysisPromptVersion,
        models,
        results,
        chat,
      },
      null,
      2,
    ) + "\n",
  );
  if (
    results.some((result) => result.status !== "ok") ||
    chat.status !== "ok"
  ) {
    process.exitCode = 1;
  }
}
