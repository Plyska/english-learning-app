import * as Select from "@radix-ui/react-select";
import { useEffect, useState } from "react";
import { Check, ChevronDown, Moon, Sun } from "lucide-react";
import { Button, Feedback, Input } from "@/shared/ui/controls";
import {
  browserTimeZone,
  getProgress,
  saveGoal,
} from "@/features/progress/api";

export function SettingsPage({
  theme,
  changeTheme,
  message,
}: {
  theme: "light" | "dark";
  changeTheme: (value: "light" | "dark") => void;
  message: string;
}) {
  const [goal, setGoal] = useState("");
  const [goalLoading, setGoalLoading] = useState(true);
  const [goalReady, setGoalReady] = useState(false);
  const [goalBusy, setGoalBusy] = useState(false);
  const [goalError, setGoalError] = useState("");
  const [goalMessage, setGoalMessage] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setGoalLoading(true);
    setGoalError("");
    getProgress(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setGoal(String(data.dailyGoal));
          setGoalReady(true);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setGoalError(
            err instanceof TypeError
              ? "Не вдалося з’єднатися із сервером."
              : err instanceof Error
                ? err.message
                : "Не вдалося завантажити ціль.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setGoalLoading(false);
      });
    return () => controller.abort();
  }, [attempt]);
  async function updateGoal(event: React.FormEvent) {
    event.preventDefault();
    setGoalBusy(true);
    setGoalError("");
    setGoalMessage("");
    try {
      await saveGoal(Number(goal), theme);
      setGoalMessage("Денну ціль збережено.");
    } catch (err) {
      setGoalError(
        err instanceof TypeError
          ? "Не вдалося з’єднатися із сервером."
          : err instanceof Error
            ? err.message
            : "Не вдалося зберегти ціль.",
      );
    } finally {
      setGoalBusy(false);
    }
  }
  return (
    <div className="settings-layout">
      <div className="page-heading">
        <h1>Налаштування</h1>
      </div>
      <section className="panel settings-panel">
        <h2>Оформлення</h2>
        <label className="label" id="theme-label" htmlFor="theme">
          Тема застосунку
        </label>
        <Select.Root
          value={theme}
          onValueChange={(value) =>
            changeTheme(value === "dark" ? "dark" : "light")
          }
        >
          <Select.Trigger
            id="theme"
            aria-labelledby="theme-label"
            className="flex min-h-12 w-full items-center justify-between gap-3 rounded-[9px] border border-border bg-background px-3.5 py-[11px] text-sm text-foreground"
          >
            <span className="flex items-center gap-2.5">
              {theme === "light" ? <Sun size={18} /> : <Moon size={18} />}
              <Select.Value />
            </span>
            <Select.Icon>
              <ChevronDown size={17} />
            </Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Content
              className="z-50 w-[var(--radix-select-trigger-width)] rounded-[10px] border border-border bg-card p-[5px] text-foreground shadow-[0_12px_28px_#20151b25]"
              position="popper"
              sideOffset={6}
              align="start"
            >
              <Select.Viewport>
                <Select.Item
                  className="flex min-h-[42px] cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-[9px] text-sm outline-none data-[highlighted]:bg-muted"
                  value="light"
                >
                  <Sun size={17} />
                  <Select.ItemText>Світла</Select.ItemText>
                  <Select.ItemIndicator className="ml-auto text-primary">
                    <Check size={16} />
                  </Select.ItemIndicator>
                </Select.Item>
                <Select.Item
                  className="flex min-h-[42px] cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-[9px] text-sm outline-none data-[highlighted]:bg-muted"
                  value="dark"
                >
                  <Moon size={17} />
                  <Select.ItemText>Темна</Select.ItemText>
                  <Select.ItemIndicator className="ml-auto text-primary">
                    <Check size={16} />
                  </Select.ItemIndicator>
                </Select.Item>
              </Select.Viewport>
            </Select.Content>
          </Select.Portal>
        </Select.Root>
        {message && <Feedback>{message}</Feedback>}
      </section>
      <section className="panel settings-panel mt-4">
        <h2>Навчання</h2>
        {goalLoading ? (
          <p role="status">Завантажуємо ціль…</p>
        ) : goalReady ? (
          <form
            className="grid gap-3"
            onSubmit={(event) => void updateGoal(event)}
          >
            <label className="label !mb-0" htmlFor="daily-goal">
              Денна ціль
            </label>
            <p className="text-sm">
              Кількість унікальних пар картка-напрямок за день.
            </p>
            <Input
              id="daily-goal"
              type="number"
              min={1}
              max={500}
              step={1}
              required
              value={goal}
              onChange={(event) => {
                setGoal(event.target.value);
                setGoalMessage("");
              }}
            />
            <Button type="submit" disabled={goalBusy}>
              {goalBusy ? "Зберігаємо…" : "Зберегти ціль"}
            </Button>
          </form>
        ) : null}
        {goalError && (
          <>
            <Feedback error>{goalError}</Feedback>
            {!goalReady && (
              <Button
                className="secondary mt-3"
                onClick={() => setAttempt((value) => value + 1)}
              >
                Спробувати ще раз
              </Button>
            )}
          </>
        )}
        {goalMessage && <Feedback>{goalMessage}</Feedback>}
        <p className="mt-4 text-sm">
          Поточна часова зона браузера: {browserTimeZone()}.
        </p>
      </section>
    </div>
  );
}
