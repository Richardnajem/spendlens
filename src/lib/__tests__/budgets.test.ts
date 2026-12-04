import { describe, expect, it } from 'vitest';
import { budgetSummary } from '../budgets';
import type { CategoryRow } from '../analytics';

const rows = (spend: Record<string, number>) =>
  Object.entries(spend).map(([id, total]) => ({ id, total }) as unknown as CategoryRow);

describe('budgetSummary', () => {
  it('returns null when no budget is set, so nothing is invented', () => {
    expect(budgetSummary('2026-02', rows({ dining: 100 }), {})).toBeNull();
    expect(budgetSummary('2026-02', rows({ dining: 100 }), { dining: 0 })).toBeNull();
  });

  it('compares spend with a steady pace, not just the line', () => {
    const summary = budgetSummary('2026-02', rows({ dining: 400, groceries: 100 }), { dining: 1000, groceries: 1000 }, new Date(2026, 1, 15))!;
    const dining = summary.rows.find((row) => row.id === 'dining')!;
    // Day 15 of a 28-day month: 15/28 of the budget is the steady pace.
    expect(dining.expected).toBeCloseTo((1000 * 15) / 28, 5);
    expect(dining.status).toBe('under');
    expect(summary.safePerDay).toBeCloseTo((2000 - 500) / 13, 5);
  });

  it('calls a category over when it passes its own budget', () => {
    const summary = budgetSummary('2026-02', rows({ dining: 1200 }), { dining: 1000 }, new Date(2026, 1, 20))!;
    expect(summary.rows[0].status).toBe('over');
    expect(summary.rows[0].remaining).toBe(-200);
  });

  it('reports spend in categories with no budget separately', () => {
    const summary = budgetSummary('2026-02', rows({ dining: 100, travel: 900 }), { dining: 1000 }, new Date(2026, 1, 10))!;
    expect(summary.unbudgeted).toBe(900);
    expect(summary.totalBudget).toBe(1000);
  });
});
