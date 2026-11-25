import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, RotateCw } from "lucide-react";
import { Button, Progress } from "@/shared/ui/controls";
import { formatDay, useProgress } from "@/features/progress/api";

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail: string;
}) {
  return (
    <div className="panel grid content-start gap-2">
      <span className="text-sm text-muted-foreground">{label}</span>
      <strong className="text-3xl font-semibold tracking-tight">{value}</strong>
      <span className="text-sm text-muted-foreground">{detail}</span>
    </div>
  );
}
function Score({
  title,
  correct,
  total,
  written,
}: {
  title: string;
  correct: number;
  total: number;
  written?: boolean;
}) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {total ? (
        <>
          <p className="mt-3 text-2xl font-semibold !text-foreground">
            {written
              ? `${Math.round((correct / total) * 100)}%`
              : `${correct} із ${total}`}
          </p>
          <p className="mt-2 text-sm">
            {written
              ? `Правильних відповідей: ${correct} із ${total}`
              : "Відповідей «Знаю» серед самооцінок"}
          </p>
        </>
      ) : (
        <p className="mt-3">Немає даних.</p>
      )}
    </section>
  );
}
export function ProgressPage() {
  const { data, loading, error, refresh } = useProgress();
  const [days, setDays] = useState<7 | 30>(7);
  if (loading && !data)
    return (
      <>
        <div className="page-heading">
          <h1>Прогрес</h1>
        </div>
        <p role="status">Завантажуємо прогрес…</p>
      </>
    );
  if (error || !data)
    return (
      <>
        <div className="page-heading">
          <h1>Прогрес</h1>
        </div>
        <div className="empty panel">
          <h2>Не вдалося завантажити прогрес</h2>
          <p role="alert">{error || "Спробуй ще раз."}</p>
          <Button onClick={refresh}>
            <RotateCw size={15} /> Спробувати ще раз
          </Button>
        </div>
      </>
    );
  const total = data.totals.cards,
    masteredPercent = total
      ? Math.round((data.totals.mastered / total) * 100)
      : null;
  const history = data.history.slice(-days),
    max = Math.max(1, ...history.map((day) => day.count));
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Прогрес</h1>
          <p className="muted mt-2">Твоє навчання в цифрах.</p>
        </div>
        <Button className="secondary" onClick={refresh}>
          <RotateCw size={15} /> Оновити
        </Button>
      </div>
      {data.activeSession && (
        <div className="panel mb-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <strong>Незавершена сесія</strong>
            <p>
              {data.activeSession.title} · коло {data.activeSession.round}
            </p>
          </div>
          <Link className="btn" to={`/study/${data.activeSession.id}`}>
            Продовжити <ArrowRight size={16} />
          </Link>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Денна ціль"
          value={`${data.todayCount} / ${data.dailyGoal}`}
          detail="Унікальних пар картка-напрямок сьогодні"
        />
        <Stat
          label="Засвоєно карток"
          value={masteredPercent === null ? "—" : `${masteredPercent}%`}
          detail={
            total
              ? `${data.totals.mastered} із ${total} карток`
              : "Поки немає карток"
          }
        />
        <Stat
          label="Час повторити"
          value={data.totals.due}
          detail="Пар картка-напрямок, для яких настав час"
        />
        <Stat
          label="Серія"
          value={data.streak}
          detail="Послідовних днів з оціненою відповіддю"
        />
      </div>
      <section className="panel mt-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2>Активність</h2>
            <p className="mt-1 text-sm">
              Унікальні пари картка-напрямок за день
            </p>
          </div>
          <div
            className="inline-flex gap-1 rounded-lg bg-muted p-1"
            role="group"
            aria-label="Період активності"
          >
            {([7, 30] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={`rounded-md px-3 py-2 text-sm ${days === value ? "bg-card font-semibold shadow-sm" : "text-muted-foreground"}`}
                aria-pressed={days === value}
                onClick={() => setDays(value)}
              >
                {value} днів
              </button>
            ))}
          </div>
        </div>
        {history.every((day) => day.count === 0) && (
          <p className="mt-4 text-sm">
            За цей період оцінених відповідей немає.
          </p>
        )}
        <div className="mt-5 overflow-x-auto">
          <div
            className="grid min-w-full items-end gap-1.5"
            style={{
              gridTemplateColumns: `repeat(${days}, minmax(${days === 30 ? 13 : 28}px, 1fr))`,
            }}
          >
            {history.map((day, index) => (
              <div
                key={day.day}
                role="img"
                aria-label={`${formatDay(day.day, { day: "numeric", month: "long" })}: ${day.count}`}
                title={`${formatDay(day.day, { day: "numeric", month: "long" })}: ${day.count}`}
                className="grid min-w-0 justify-items-center gap-2"
              >
                <div className="flex h-28 w-full items-end">
                  <span
                    className="block w-full rounded-t bg-primary"
                    style={{
                      height: day.count
                        ? `${Math.max(5, (day.count / max) * 100)}%`
                        : "2px",
                      opacity: day.count ? 0.82 : 0.18,
                    }}
                  />
                </div>
                <span
                  aria-hidden="true"
                  className="text-[11px] text-muted-foreground"
                >
                  {days === 7 || index % 5 === 0 || index === history.length - 1
                    ? formatDay(day.day, { day: "numeric" })
                    : " "}
                </span>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-3 text-xs">
          Дні збережено за часовою зоною, що діяла під час відповіді. Поточна
          зона: {data.timeZone}.
        </p>
      </section>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Score title="Письмові відповіді" {...data.written} written />
        <Score title="Самооцінка в картках" {...data.selfRated} />
      </div>
      <section className="mt-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Колекції</h2>
          <Link className="back !mb-0" to="/collections">
            Усі колекції <ArrowRight size={15} />
          </Link>
        </div>
        {data.collections.length ? (
          <div className="grid gap-3">
            {data.collections.map((collection) => (
              <Link
                key={collection.id}
                to={`/collections/${collection.id}`}
                className="panel grid gap-3 transition-colors hover:border-primary"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <strong className="text-lg">{collection.title}</strong>
                  <span className="text-sm text-muted-foreground">
                    {collection.total
                      ? `${collection.mastered} із ${collection.total} засвоєно`
                      : "Немає карток"}
                  </span>
                </div>
                {collection.total > 0 && (
                  <Progress
                    value={collection.mastered}
                    max={collection.total}
                    label={`Прогрес колекції ${collection.title}`}
                  />
                )}
                <span className="text-sm text-muted-foreground">
                  Нові: {collection.newCards} · Вивчаю: {collection.learning} ·
                  Засвоєні: {collection.mastered} · Час повторити:{" "}
                  {collection.due} пар
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty panel">
            <h2>Колекцій ще немає</h2>
            <p>Створи колекцію, щоб почати відстежувати навчання.</p>
            <Link className="btn" to="/collections">
              До колекцій
            </Link>
          </div>
        )}
      </section>
    </>
  );
}
