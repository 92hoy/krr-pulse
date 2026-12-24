import { AiBudget, utcDay, type AiBudgetNamespace } from './aiBudget.ts';

/** In-memory stand-in for the Durable Object, for tests and local evals. */
export function memoryBudget(today: () => string = utcDay): AiBudgetNamespace & { counters: Map<string, number> } {
  const counters = new Map<string, number>();
  const budget = new AiBudget(
    {
      get: (key) => counters.get(key) ?? 0,
      set: (key, value) => void counters.set(key, value),
      clear: () => counters.clear(),
    },
    today,
  );
  const stub = {
    peek: async (visitor: string) => budget.peek(visitor),
    reserve: async (visitor: string) => budget.reserve(visitor),
    takeCall: async () => budget.takeCall(),
  };
  return { counters, getByName: () => stub };
}
