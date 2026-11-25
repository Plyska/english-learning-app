import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import { FlashcardFaces } from "@/features/flashcards/FlashcardFaces";
import { exampleCollection } from "@/entities/card/example";
import {
  Badge,
  Button,
  Progress,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from "@/shared/ui/controls";
import { ConfirmAction } from "@/shared/ui/dialogs";

export function ExampleCollectionDetails() {
  const { id } = useParams();
  if (id !== "example") return <MissingCollection />;
  const { cards, title } = exampleCollection;
  return (
    <>
      <Link className="back" to="/collections">
        <ArrowLeft size={16} />
        До колекцій
      </Link>
      <div className="page-heading">
        <div>
          <Badge>Демонстраційна колекція</Badge>
          <h1>{title}</h1>
        </div>
        <Link className="btn" to="/study/example">
          Повторити <ArrowRight size={16} />
        </Link>
      </div>
      <section aria-label="Картки колекції" className="grid gap-3">
        {cards.map((card) => (
          <article key={card.english} className="panel grid gap-1">
            <strong
              lang="en"
              className="text-xl font-semibold text-primary sm:text-2xl"
            >
              {card.english}
            </strong>
            <span lang="uk" className="text-lg font-medium text-foreground">
              {card.ukrainian}
            </span>
          </article>
        ))}
      </section>
    </>
  );
}

function MissingCollection() {
  return (
    <div className="empty panel">
      <h1>Колекцію не знайдено</h1>
      <Link className="btn" to="/collections">
        До колекцій
      </Link>
    </div>
  );
}

export function StudyPage() {
  const { sessionId } = useParams();
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [direction, setDirection] = useState("en");
  if (sessionId !== "example")
    return (
      <div className="empty panel">
        <h1>Сесію не знайдено</h1>
        <Link to="/collections" className="btn">
          До колекцій
        </Link>
      </div>
    );
  const { cards } = exampleCollection;
  const card = cards[index];
  function restart() {
    setIndex(0);
    setFlipped(false);
  }
  if (!card)
    return (
      <div className="empty panel">
        <Badge>Приклад</Badge>
        <h1>Повторення завершено</h1>
        <p>
          Переглянуто всі {cards.length} картки. Демонстраційні відповіді не
          враховуються в прогресі.
        </p>
        <Button onClick={restart}>Повторити ще раз</Button>
        <Link className="back" to="/collections/example">
          До колекції
        </Link>
      </div>
    );
  const flashcard = (
    <button
      className="study-card"
      aria-label={`${(direction === "en") !== flipped ? card.english : card.ukrainian}. Перевернути картку`}
      style={{ perspective: "1200px" }}
      aria-pressed={flipped}
      onClick={() => setFlipped(!flipped)}
    >
      <FlashcardFaces
        flipped={flipped}
        frontText={direction === "en" ? card.english : card.ukrainian}
        backText={direction === "en" ? card.ukrainian : card.english}
        frontLanguage={direction === "en" ? "en" : "uk"}
        backExample={card.exampleEn}
      />
    </button>
  );
  return (
    <>
      <Link to="/collections/example" className="back">
        <ArrowLeft size={16} />
        До колекції
      </Link>
      <div className="page-heading">
        <h1>Повторення</h1>
        <Badge>Приклад</Badge>
      </div>
      <section className="panel w-full">
        <Tabs
          value={direction}
          onValueChange={(next) => {
            setDirection(next);
            setFlipped(false);
          }}
        >
          <TabList
            className="inline-flex gap-1 rounded-lg bg-muted p-1"
            aria-label="Напрямок повторення"
          >
            <Tab
              className="rounded-[5px] px-3 py-[7px] text-[13px] data-[state=active]:bg-card data-[state=active]:font-[650]"
              value="en"
            >
              EN → UK
            </Tab>
            <Tab
              className="rounded-[5px] px-3 py-[7px] text-[13px] data-[state=active]:bg-card data-[state=active]:font-[650]"
              value="uk"
            >
              UK → EN
            </Tab>
          </TabList>
          <TabPanel value={direction} key={direction}>
            {flashcard}
          </TabPanel>
        </Tabs>
        <div className="practice-status">
          <span>
            Картка {index + 1} із {cards.length}
          </span>
          <Progress
            value={index + 1}
            max={cards.length}
            label="Позиція в колекції"
          />
        </div>
        <div className="button-row">
          <ConfirmAction
            trigger={
              <Button className="secondary">
                <RotateCcw size={15} />
                Спочатку
              </Button>
            }
            title="Почати повторення спочатку?"
            description="Ти повернешся до першої картки прикладу."
            action="Почати спочатку"
            onConfirm={restart}
          />
          <Button
            onClick={() => {
              setIndex(index + 1);
              setFlipped(false);
            }}
          >
            {index + 1 === cards.length ? "Завершити" : "Наступна картка"}
            <ArrowRight size={16} />
          </Button>
        </div>
      </section>
    </>
  );
}
