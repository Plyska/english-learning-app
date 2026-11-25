import { m, useReducedMotion } from "framer-motion";

type Props = {
  flipped: boolean;
  frontText: string;
  backText: string;
  frontLanguage: "en" | "uk";
  backExample?: string;
};

export function FlashcardFaces({
  flipped,
  frontText,
  backText,
  frontLanguage,
  backExample,
}: Props) {
  const reducedMotion = useReducedMotion();
  return (
    <m.span
      className="grid w-full"
      style={{ transformStyle: "preserve-3d" }}
      initial={false}
      animate={{ rotateY: flipped ? 180 : 0 }}
      transition={{
        duration: reducedMotion ? 0 : 0.55,
        ease: [0.22, 1, 0.36, 1],
      }}
    >
      <span
        className="col-start-1 row-start-1 flex flex-col items-center justify-center gap-[18px]"
        style={{ backfaceVisibility: "hidden" }}
        aria-hidden={flipped}
      >
        <strong className="max-w-full break-words" lang={frontLanguage}>
          {frontText}
        </strong>
        <span>Натисни, щоб побачити переклад</span>
      </span>
      <span
        className="col-start-1 row-start-1 flex flex-col items-center justify-center gap-[18px]"
        style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
        aria-hidden={!flipped}
      >
        <strong
          className="max-w-full break-words"
          lang={frontLanguage === "en" ? "uk" : "en"}
        >
          {backText}
        </strong>
        <span>{backExample || "Натисни, щоб перевернути"}</span>
      </span>
    </m.span>
  );
}
