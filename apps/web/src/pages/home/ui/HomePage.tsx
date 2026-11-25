import { useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  RotateCw,
} from "lucide-react";
import { Button, Progress } from "@/shared/ui/controls";
import { formatDay, useProgress } from "@/features/progress/api";
import { modules } from "@/shared/config/sections";
import { exampleCollection } from "@/entities/card/example";

export function HomePage() {
  const [reverse, setReverse] = useState(false);
  const { data, loading, error, refresh } = useProgress();
  const dueCollection = data?.collections.find(
    (collection) => collection.due > 0 && collection.dueDirection,
  );
  const word = exampleCollection.cards[0];
  const reduceMotion = useReducedMotion();
  return (
    <>
      <div className="page-heading dashboard-heading">
        <h1>Мій простір</h1>
        <p className="date">
          <CalendarDays size={15} />
          {data
            ? formatDay(data.today, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })
            : new Intl.DateTimeFormat("uk-UA", {
                weekday: "long",
                day: "numeric",
                month: "long",
              }).format(new Date())}
        </p>
      </div>
      <section className="feature-card" aria-labelledby="cards-heading">
        <div className="feature-copy">
          <div className="hero-label">
            <BookOpen size={16} />
            EN → UK
          </div>
          <h2 id="cards-heading">Картки зі словами</h2>
          <p>Повторюй слова й вирази в обох напрямках.</p>
          <Link className="btn hero-btn" to="/collections">
            Відкрити колекції <ArrowRight size={17} />
          </Link>
        </div>
        <div className="paper-art">
          <button
            className="paper-card"
            onClick={() => setReverse(!reverse)}
            aria-label="Перевернути приклад картки"
            aria-pressed={reverse}
          >
            <span className="paper-meta">
              {reverse ? "Українська" : "English"}
              <RotateCw size={14} />
            </span>
            <span className="paper-word-slot" aria-live="polite">
              <AnimatePresence mode="wait" initial={false}>
                <m.span
                  key={reverse ? "uk" : "en"}
                  className="paper-word"
                  lang={reverse ? "uk" : "en"}
                  initial={reduceMotion ? false : { opacity: 0, y: 7 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -7 }}
                  transition={{ duration: reduceMotion ? 0 : 0.15 }}
                >
                  {reverse ? word.ukrainian : word.english}
                </m.span>
              </AnimatePresence>
            </span>
            <span className="paper-line" />
            <span className="paper-caption">Приклад картки</span>
          </button>
        </div>
      </section>
      <section className="directions" aria-labelledby="directions-heading">
        <h2 id="directions-heading">Напрями навчання</h2>
        <div className="module-grid">
          {modules.slice(1).map(({ path, title, description, icon: Icon }) => (
            <Link className="module-card" key={path} to={path}>
              <div className="module-top">
                <span className="module-icon">
                  <Icon size={23} />
                </span>
                <ArrowUpRight size={18} />
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
            </Link>
          ))}
        </div>
      </section>
      <section aria-labelledby="today-heading" className="today flex-wrap">
        <div>
          <h2 id="today-heading">Сьогодні</h2>
          {loading && !data ? (
            <p role="status">Завантажуємо прогрес…</p>
          ) : error ? (
            <>
              <p role="alert">{error}</p>
              <Button className="secondary mt-2" onClick={refresh}>
                Спробувати ще раз
              </Button>
            </>
          ) : (
            data && (
              <>
                <p>
                  {data.totals.due > 0
                    ? `Час повторити: ${data.totals.due} пар картка-напрямок.`
                    : "Зараз немає карток, час повторення яких настав."}
                </p>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
                  {data.activeSession && (
                    <Link
                      className="back !mb-0"
                      to={`/study/${data.activeSession.id}`}
                    >
                      Продовжити сесію · {data.activeSession.title}{" "}
                      <ArrowRight size={15} />
                    </Link>
                  )}
                  {dueCollection && (
                    <Link
                      className="back !mb-0"
                      to={`/collections/${dueCollection.id}/practice?scope=due&direction=${dueCollection.dueDirection}`}
                    >
                      Повторити · {dueCollection.title} <ArrowRight size={15} />
                    </Link>
                  )}
                </div>
              </>
            )
          )}
        </div>
        {data && !error && (
          <div className="goal">
            <span>
              Денна ціль · {data.todayCount} із {data.dailyGoal} пар
            </span>
            <Progress
              value={Math.min(data.todayCount, data.dailyGoal)}
              max={data.dailyGoal}
              label="Денна ціль"
            />
          </div>
        )}
        <Link
          className="icon-button"
          to="/progress"
          aria-label="Переглянути прогрес"
        >
          <ArrowRight size={16} />
        </Link>
      </section>
    </>
  );
}
