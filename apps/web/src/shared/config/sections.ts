import {
  AudioLines,
  BookOpenText,
  Captions,
  ChartNoAxesColumnIncreasing,
  GalleryVerticalEnd,
  LayoutDashboard,
  ListChecks,
  Settings2,
} from "lucide-react";

export const modules = [
  {
    path: "/collections",
    title: "Картки",
    icon: GalleryVerticalEnd,
    description: "Колекції англо-українських пар для повторення.",
  },
  {
    path: "/songs",
    title: "Пісні",
    icon: AudioLines,
    description: "Лексика, граматика й підтекст у твоїх улюблених піснях.",
  },
  {
    path: "/lessons",
    title: "Граматика",
    icon: BookOpenText,
    description: "Правила та вправи з PDF-уроків викладача.",
  },
  {
    path: "/vocabulary",
    title: "Тренажер слів",
    icon: ListChecks,
    description: "Слова з уроків і власні доповнення в одному словнику.",
  },
  {
    path: "/subtitles",
    title: "Субтитри",
    icon: Captions,
    description: "Переклад слів під час перегляду та збереження в картки.",
  },
] as const;

export const overview = { path: "/", title: "Огляд", icon: LayoutDashboard };
export const progress = {
  path: "/progress",
  title: "Прогрес",
  icon: ChartNoAxesColumnIncreasing,
};
export const settings = {
  path: "/settings",
  title: "Налаштування",
  icon: Settings2,
};
export const navigation = [overview, ...modules, progress, settings];
