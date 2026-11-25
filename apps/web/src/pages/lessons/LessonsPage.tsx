import { Link } from "react-router-dom";
import { BookOpenText } from "lucide-react";
import { PlannedModule } from "@/shared/ui/planned-module";

export function LessonsPage() {
  return (
    <PlannedModule
      title="Граматика"
      icon={BookOpenText}
      heading="Уроки викладача"
    >
      <p>
        Тут з’являться правила, приклади й вправи з твоїх PDF. Слова з уроків
        поповнюватимуть спільний словник.
      </p>
      <Link className="back" to="/vocabulary">
        До тренажера слів →
      </Link>
    </PlannedModule>
  );
}
