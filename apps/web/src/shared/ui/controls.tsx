import type { ComponentProps } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/shared/lib/utils";

export function Button({
  className,
  type = "button",
  ...props
}: ComponentProps<"button">) {
  return <button type={type} className={cn("btn", className)} {...props} />;
}
export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn("field", className)} {...props} />;
}
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn("field", className)} {...props} />;
}
export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn("field", className)} {...props} />;
}
export function Badge({ children }: ComponentProps<"span">) {
  return <span className="badge">{children}</span>;
}
export function Progress({
  value,
  max,
  label,
}: {
  value: number;
  max: number;
  label: string;
}) {
  return (
    <progress className="meter" aria-label={label} value={value} max={max} />
  );
}
export function Feedback({
  children,
  error = false,
}: {
  children: React.ReactNode;
  error?: boolean;
}) {
  return (
    <p
      role={error ? "alert" : "status"}
      className={error ? "feedback error" : "feedback"}
    >
      {children}
    </p>
  );
}
export const Tabs = TabsPrimitive.Root;
export const TabList = TabsPrimitive.List;
export const Tab = TabsPrimitive.Trigger;
export const TabPanel = TabsPrimitive.Content;
