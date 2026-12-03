import type { SongAnalysis } from "../api/analyze";

export type Annotation = {
  itemId: string;
  quote: string;
  category: "vocabulary" | "grammar" | "subtext";
  title: string;
  explanation: string;
  example?: string;
  uncertainty?: string;
};

export function getAnnotations(analysis: SongAnalysis): Annotation[] {
  return [
    ...analysis.vocabulary.map((item, index) => ({
      itemId: `vocabulary:${index}`,
      quote: item.quote,
      category: "vocabulary" as const,
      title: `${item.expression} — ${item.meaningUk}`,
      explanation: item.explanationUk,
      example: item.exampleEn,
    })),
    ...analysis.grammar.map((item, index) => ({
      itemId: `grammar:${index}`,
      quote: item.quote,
      category: "grammar" as const,
      title: item.construction,
      explanation: item.explanationUk,
      example: item.exampleEn,
    })),
    ...analysis.subtext.map((item, index) => ({
      itemId: `subtext:${index}`,
      quote: item.quote,
      category: "subtext" as const,
      title: "Можливе значення",
      explanation: item.interpretationUk,
      uncertainty: item.uncertaintyUk,
    })),
  ];
}

export function splitLyrics(lyrics: string, annotations: Annotation[]) {
  const matches: { start: number; end: number; index: number }[] = [];
  annotations.forEach((annotation, index) => {
    if (!annotation.quote) return;
    let start = lyrics.indexOf(annotation.quote);
    while (start !== -1) {
      matches.push({ start, end: start + annotation.quote.length, index });
      start = lyrics.indexOf(annotation.quote, start + 1);
    }
  });
  const boundaries = [
    ...new Set([
      0,
      lyrics.length,
      ...matches.flatMap(({ start, end }) => [start, end]),
    ]),
  ].sort((a, b) => a - b);
  return boundaries.slice(0, -1).map((start, index) => {
    const end = boundaries[index + 1];
    return {
      start,
      text: lyrics.slice(start, end),
      annotationIndexes: matches
        .filter((match) => match.start <= start && match.end >= end)
        .map((match) => match.index),
    };
  });
}
