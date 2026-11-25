/* global document */
// Read the term list rendered for the signed-in learner.
function readVisibleSet() {
  const first =
    '.SetPageTerm-wordText, [data-testid="set-page-term-word-text"], [data-testid="set-page-term-word"]';
  const second =
    '.SetPageTerm-definitionText, [data-testid="set-page-term-definition-text"], [data-testid="set-page-term-definition"]';
  const sides =
    '.TermText, [data-testid="TermText"], [data-testid="set-page-term-card-side"]';
  const visible = (element) =>
    element.getClientRects().length &&
    !element.closest('[hidden], [aria-hidden="true"]');
  const rows = Array.from(
    document.querySelectorAll(
      '.SetPageTermsList-term, .SetPageTerms-term, [data-testid="set-page-term"], [data-testid="set-page-term-card"], .SetPageTerm',
    ),
  ).filter(visible);
  // Some layouts put two TermText spans inside an unnamed list row.
  if (!rows.length) {
    const heading = Array.from(document.querySelectorAll("h2,h3")).find(
      (h) =>
        /\(\s*\d+\s*\)/.test(h.innerText) &&
        /terms|термін|begriffe|pojm|termín/i.test(h.innerText),
    );
    let list = heading?.parentElement;
    while (
      list &&
      list.tagName !== "MAIN" &&
      list.tagName !== "BODY" &&
      !list.querySelector(sides)
    )
      list = list.parentElement;
    if (!list || ["BODY", "MAIN"].includes(list.tagName)) return null;
    for (const term of list.querySelectorAll(sides)) {
      if (!visible(term) || term.querySelector(sides)) continue;
      let row = term.parentElement;
      while (row && row !== list && row.querySelectorAll(sides).length < 2)
        row = row.parentElement;
      if (row && row !== list && !rows.includes(row)) rows.push(row);
    }
  }
  if (!rows.length) return null;
  const cards = [];
  for (const row of rows.filter(
    (row) => !rows.some((other) => other !== row && row.contains(other)),
  )) {
    let a = row.querySelector(first),
      b = row.querySelector(second);
    if (!a || !b) {
      const texts = Array.from(row.querySelectorAll(sides)).filter(
        (node) => visible(node) && !node.querySelector(sides),
      );
      if (texts.length !== 2)
        return {
          error:
            "Не вдалося розпізнати обидві сторони карток. Перевір список термінів у Quizlet.",
        };
      [a, b] = texts;
    }
    const english = a.innerText.trim(),
      ukrainian = b.innerText.trim();
    if (!english || !ukrainian)
      return {
        error:
          "Є картка без тексту з одного боку. Використай текстовий імпорт для потрібних пар.",
      };
    cards.push({ english, ukrainian });
  }
  const heading = Array.from(
    document.querySelectorAll("h1,h2,h3,[role=heading]"),
  ).find(
    (h) =>
      /terms|термін|begriffe|pojm|termín/i.test(h.innerText) &&
      /\(\s*[\d\s,.]+\s*\)/.test(h.innerText),
  );
  const count = heading?.innerText.match(/\(([\d\s,.]+)\)/)?.[1];
  if (count && Number(count.replace(/\D/g, "")) > cards.length)
    return {
      error: `У наборі ${count} карток, а відкрито ${cards.length}. Покажи весь список у Quizlet і повтори імпорт.`,
    };
  return {
    title: (
      document.querySelector("h1")?.innerText ||
      document.title.replace(/\s*(Flashcards)?\s*\|\s*Quizlet.*$/i, "")
    ).trim(),
    cards,
  };
}
readVisibleSet();
