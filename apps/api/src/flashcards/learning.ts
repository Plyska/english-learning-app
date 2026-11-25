export function normalizeAnswer(value: string) {
  return value
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u02bc\u0060\u00b4]/gu, "'")
    .trim()
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("uk");
}
export function isCorrectAnswer(
  answer: string,
  expected: string,
  alternatives: string[],
) {
  const normalized = normalizeAnswer(answer);
  return (
    normalized.length > 0 &&
    [expected, ...alternatives].some(
      (value) => normalizeAnswer(value) === normalized,
    )
  );
}
export function nextSchedule(
  previous: { stage: number; dueAt: Date | null; lapses: number } | null,
  correct: boolean,
  now: Date,
) {
  const due = !previous?.dueAt || previous.dueAt.getTime() <= now.getTime();
  if (!due && previous)
    return {
      stage: previous.stage,
      dueAt: previous.dueAt,
      lapses: previous.lapses,
      changed: false,
    };
  const stage = correct ? Math.min((previous?.stage ?? 0) + 1, 5) : 0;
  const intervals = [0, 1, 3, 7, 14, 30];
  return {
    stage,
    dueAt: new Date(
      now.getTime() + (correct ? intervals[stage] * 86400000 : 600000),
    ),
    lapses: (previous?.lapses ?? 0) + (correct ? 0 : 1),
    changed: true,
  };
}
