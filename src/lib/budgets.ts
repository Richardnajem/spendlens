import type { CategoryId, Settings } from './types';
import type { CategoryRow } from './analytics';
import { CATEGORY_BY_ID } from './catalog';

export type BudgetStatus = 'over' | 'ahead' | 'on-track' | 'under';

export interface BudgetRow {
  id: CategoryId;
  label: string;
  color: string;
  budget: number;
  spent: number;
  /** Share of the budget already spent, 0–1+ (can exceed 1). */
  pct: number;
  remaining: number;
  /** What a steady pace would have spent by today. */
  expected: number;
  status: BudgetStatus;
}

export interface BudgetSummary {
  rows: BudgetRow[];
  totalBudget: number;
  totalSpent: number;
  remaining: number;
  pct: number;
  monthProgress: number;
  daysLeft: number;
  safePerDay: number;
  /** Spend this month in categories with no budget set. */
  unbudgeted: number;
}

function daysInMonth(month: string): number {
  const [year, mm] = month.split('-').map(Number);
  return new Date(year, mm, 0).getDate();
}

/**
 * Budget pacing. "Ahead" and "under" compare what has been spent with what a
 * steady pace would have spent by today — a budget is a line, pacing is the
 * question people actually ask. Returns null when no budget is set, so the UI
 * shows nothing rather than an empty grid.
 */
export function budgetSummary(
  month: string,
  categories: CategoryRow[],
  budgets: Settings['budgets'],
  now = new Date(),
): BudgetSummary | null {
  const entries = Object.entries(budgets ?? {}).filter(([, value]) => Number(value) > 0) as Array<[CategoryId, number]>;
  if (entries.length === 0) return null;

  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const total = daysInMonth(month);
  const monthProgress =
    month > today ? 0 : month < today ? 1 : Math.min(1, now.getDate() / total);
  const daysLeft = month === today ? Math.max(0, total - now.getDate()) : month < today ? 0 : total;

  const spentByCategory = new Map(categories.map((c) => [c.id, c.total]));

  const rows: BudgetRow[] = entries.map(([id, budget]) => {
    const spent = spentByCategory.get(id) ?? 0;
    const expected = budget * monthProgress;
    const pct = budget > 0 ? spent / budget : 0;
    const status: BudgetStatus =
      spent > budget ? 'over' : spent > expected * 1.1 ? 'ahead' : spent < expected * 0.85 ? 'under' : 'on-track';
    const meta = CATEGORY_BY_ID[id];
    return {
      id,
      label: meta?.label ?? id,
      color: meta?.color ?? '#64748b',
      budget,
      spent,
      pct,
      remaining: budget - spent,
      expected,
      status,
    };
  });

  rows.sort((a, b) => b.pct - a.pct);

  const totalBudget = rows.reduce((sum, row) => sum + row.budget, 0);
  const totalSpent = rows.reduce((sum, row) => sum + row.spent, 0);
  const budgetedIds = new Set(entries.map(([id]) => id));
  const unbudgeted = categories
    .filter((category) => !budgetedIds.has(category.id))
    .reduce((sum, category) => sum + category.total, 0);

  return {
    rows,
    totalBudget,
    totalSpent,
    remaining: totalBudget - totalSpent,
    pct: totalBudget > 0 ? totalSpent / totalBudget : 0,
    monthProgress,
    daysLeft,
    safePerDay: daysLeft > 0 && totalBudget - totalSpent > 0 ? (totalBudget - totalSpent) / daysLeft : 0,
    unbudgeted,
  };
}
