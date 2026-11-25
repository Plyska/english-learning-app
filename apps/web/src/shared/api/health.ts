import type { HealthResponse } from "@english/contracts";

export async function checkHealth(signal: AbortSignal): Promise<boolean> {
  const response = await fetch("/api/health", { signal, cache: "no-store" });
  if (!response.ok) return false;
  const data: Partial<HealthResponse> | null = await response.json();
  return data?.status === "ok";
}
