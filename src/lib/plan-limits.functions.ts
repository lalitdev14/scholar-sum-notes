import { createServerFn } from "@tanstack/react-start";

/** The limits shown on the Plans page, which is public: numbers only, nothing about anyone. */
export const getPlanLimits = createServerFn({ method: "GET" }).handler(async () => {
  const { loadPlanLimits } = await import("./plan-limits.server");
  return loadPlanLimits();
});
