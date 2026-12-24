import { DurableObject } from 'cloudflare:workers';
import { AiBudget, type AiBudgetStub, type BudgetState, type Reservation } from './aiBudget.ts';

/** One instance for the whole site; holds today's AI usage counters. Rules are in aiBudget.ts. */
export class AiBudgetObject extends DurableObject implements AiBudgetStub {
  private readonly budget: AiBudget;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never);
    const kv = ctx.storage.kv;
    this.budget = new AiBudget({
      get: (key) => kv.get<number>(key) ?? 0,
      set: (key, value) => kv.put(key, value),
      clear: () => {
        for (const [key] of [...kv.list()]) kv.delete(key);
      },
    });
  }

  async peek(visitor: string): Promise<BudgetState> {
    return this.budget.peek(visitor);
  }

  async reserve(visitor: string): Promise<Reservation> {
    return this.budget.reserve(visitor);
  }

  async takeCall(): Promise<boolean> {
    return this.budget.takeCall();
  }
}
