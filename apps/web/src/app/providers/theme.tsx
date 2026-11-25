import { useLayoutEffect, useState } from "react";

export type Theme = "light" | "dark";
const themeKey = "english-learning:theme";
function getTheme(): Theme {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    /* Follow the device preference when storage is unavailable. */
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(getTheme);
  const [message, setMessage] = useState("");
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  function changeTheme(next: Theme) {
    setTheme(next);
    try {
      localStorage.setItem(themeKey, next);
      setMessage("Тему збережено.");
    } catch {
      setMessage(
        "Тему застосовано до закриття сторінки. Браузер не дозволив її зберегти.",
      );
    }
  }
  return { theme, changeTheme, message };
}
