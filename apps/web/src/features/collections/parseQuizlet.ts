type Pair = { english: string; ukrainian: string };
type Parsed = { cards: Pair[]; error?: string };

export function parseQuizlet(text: string, reversed = false): Parsed {
  const invalid = (error: string): Parsed => ({ cards: [], error });
  if (text.length > 200_000)
    return invalid("Текст завеликий. Встав набір частинами.");
  const rows = text
    .split(/\r\n|\r|\n/)
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => line.trim().length > 0);
  if (!rows.length) return { cards: [] };
  if (rows.length === 1 && /^https?:\/\/\S+$/i.test(rows[0].line.trim()))
    return invalid(
      "Відкрий посилання у Quizlet і скопіюй самі слова з перекладами.",
    );

  const tabular = rows.some(({ line }) => line.includes("\t"));
  const stride = tabular ? 1 : 2;
  if (Math.ceil(rows.length / stride) > 1000)
    return invalid(
      "За один раз можна додати до 1000 карток. Розділи текст на частини.",
    );
  const cards: Pair[] = [];
  for (let i = 0; i < rows.length; i += stride) {
    const row = rows[i];
    const cells = tabular
      ? row.line.split("\t")
      : [row.line, rows[i + 1]?.line ?? ""];
    const [first, second] = cells.map((cell) => cell.trim());
    if (cells.length !== 2 || !first || !second)
      return invalid(
        `Перевір рядок ${row.number}. Кожне слово повинно мати переклад. Використовуй один формат для всього тексту.`,
      );
    if (first.length > 1000 || second.length > 1000)
      return invalid(
        `Перевір рядок ${row.number}. Кожна сторона картки може містити до 1000 символів.`,
      );
    cards.push(
      reversed
        ? { english: second, ukrainian: first }
        : { english: first, ukrainian: second },
    );
  }
  return { cards };
}
