import { Link } from "react-router-dom";
import { Captions } from "lucide-react";
import { PlannedModule } from "@/shared/ui/planned-module";

export function SubtitlesPage() {
  return (
    <PlannedModule title="Субтитри" icon={Captions} heading="Слова з перегляду">
      <p>
        Розширення Chrome для Rezka показуватиме переклад при наведенні на слово
        в субтитрах. Обране слово можна буде додати до колекції разом із
        реплікою.
      </p>
      <Link className="back" to="/collections">
        До колекцій →
      </Link>
    </PlannedModule>
  );
}
