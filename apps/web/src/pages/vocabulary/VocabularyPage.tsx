import { Link } from "react-router-dom";
import { ListChecks } from "lucide-react";
import { PlannedModule } from "@/shared/ui/planned-module";

export function VocabularyPage() {
  return (
    <PlannedModule
      title="Тренажер слів"
      icon={ListChecks}
      heading="Словник для повторення"
    >
      <p>
        Сюди потраплять слова з усіх PDF-уроків і слова, додані вручну. Після
        наповнення словника тут з’явиться відсоток засвоєних слів.
      </p>
      <Link className="back" to="/lessons">
        До уроків →
      </Link>
    </PlannedModule>
  );
}
