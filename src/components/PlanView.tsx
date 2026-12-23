import { useMemo, useState } from 'react';
import { Target, TrendingDown } from 'lucide-react';
import { analyse, type MonthFilter } from '../lib/analytics';
import { budgetSummary } from '../lib/budgets';
import { CATEGORIES, categoryColor } from '../lib/catalog';
import { money, moneyInt, monthLabel, percent } from '../lib/format';
import type { SpendLedger } from '../lib/useSpend';
import type { CategoryId, Settings } from '../lib/types';
import { Card, Empty, InfoTip } from './ui';

function thisMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(month: string, delta: number): string {
  const [year, mm] = month.split('-').map(Number);
  const date = new Date(year, mm - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * The plan: income, a budget per category, and what that means in days left.
 *
 * Every figure is arithmetic over the rows already on screen — spend from the
 * ledger, budgets and income as typed. The "what if" numbers are stated as a
 * hypothetical, never folded into a total as if they had happened.
 */
export function PlanView({
  ledger,
  overrides,
  rules,
  settings,
  currency,
  month,
  onUpdate,
}: {
  ledger: SpendLedger;
  overrides: Record<string, string>;
  rules: Array<{ id: string; pattern: string; category: CategoryId }>;
  settings: Settings;
  currency: string;
  month: MonthFilter;
  onUpdate: (patch: Partial<Settings>) => void;
}) {
  const planMonth = month === 'all' ? thisMonth() : month;
  const previous = shiftMonth(planMonth, -1);

  const view = useMemo(
    () => analyse(ledger.transactions, overrides, planMonth, currency, rules),
    [ledger.transactions, overrides, planMonth, currency, rules],
  );
  const previousView = useMemo(
    () => analyse(ledger.transactions, overrides, previous, currency, rules),
    [ledger.transactions, overrides, previous, currency, rules],
  );
  const budget = budgetSummary(planMonth, view.categories, settings.budgets);
  const previousBudget = budgetSummary(previous, previousView.categories, settings.budgets);
  const previousMonth = analysisMonth(previousView, previous);

  const [cuts, setCuts] = useState<Record<string, number>>({});
  const [showAll, setShowAll] = useState(false);

  const income = settings.monthlyIncome;
  const spent = view.total;
  const spentShare = income > 0 ? spent / income : null;

  const rows = useMemo(() => {
    const spentByCategory = new Map(view.categories.map((row) => [row.id, row.total]));
    return CATEGORIES.map((category) => ({
      id: category.id,
      label: category.label,
      color: category.color,
      spent: spentByCategory.get(category.id) ?? 0,
      budget: settings.budgets?.[category.id] ?? 0,
    })).sort((a, b) => b.spent - a.spent || b.budget - a.budget);
  }, [view.categories, settings.budgets]);

  const visible = showAll ? rows : rows.filter((row) => row.spent > 0 || row.budget > 0);
  const topBySpend = rows.filter((row) => row.spent > 0).slice(0, 3);

  const cutTotal = topBySpend.reduce((sum, row) => sum + (row.spent * (cuts[row.id] ?? 0)) / 100, 0);
  const projected = spent - cutTotal;

  const budgetedTotal = budget?.totalBudget ?? 0;
  const unbudgeted = budget?.unbudgeted ?? spent;

  if (ledger.transactions.length === 0) {
    return (
      <Card title="The plan" hint="Budgets and income sit on top of the ledger.">
        <Empty>No rows yet — nothing to plan against.</Empty>
      </Card>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <Card
        title={`${monthLabel(planMonth)} so far`}
        hint="Spend is this month's rows; income and budgets are what you typed in. Nothing here is estimated."
        action={<span className="chip">{view.count} payments</span>}
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Figure label="Spent" value={money(spent, currency)} />
          <Figure
            label="Income"
            value={income > 0 ? money(income, currency) : 'not set'}
            note={income > 0 ? (spentShare !== null ? `${percent(spentShare, 0)} of it` : undefined) : 'add it below'}
          />
          <Figure
            label={income > 0 ? 'Left of income' : 'Budget left'}
            value={
              income > 0
                ? money(income - spent, currency)
                : budget
                  ? money(budget.remaining, currency)
                  : 'no budget set'
            }
          />
          <Figure
            label="Safe a day"
            value={budget && budget.safePerDay > 0 ? moneyInt(budget.safePerDay, currency) : '—'}
            note={budget ? `${budget.daysLeft} day${budget.daysLeft === 1 ? '' : 's'} left` : 'set a budget'}
          />
        </div>

        {income > 0 && (
          <div className="mt-4">
            <div className="h-2 overflow-hidden rounded-full bg-white/8">
              <div
                className={`h-full rounded-full ${spentShare !== null && spentShare > 1 ? 'bg-rose-400' : 'bg-violet-400'}`}
                style={{ width: `${Math.min(100, Math.max(1, (spentShare ?? 0) * 100))}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-white/35">
              {spentShare !== null && spentShare > 1
                ? `Spending is ${percent(spentShare - 1, 0)} past the income you set.`
                : `${percent(spentShare ?? 0, 0)} of the income you set has been spent.`}
            </p>
          </div>
        )}

        {budget && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Figure label="Budgeted" value={money(budgetedTotal, currency)} />
            <Figure label="Used" value={percent(budget.pct, 0)} note={`${money(budget.totalSpent, currency)} of it`} />
            <Figure label="Not in a budget" value={money(unbudgeted, currency)} note="categories with no budget" />
          </div>
        )}
      </Card>

      <Card
        title="Income and budgets"
        hint="A budget is a monthly line per category. Leave it empty to not budget that category — an empty box is not zero."
        action={
          <button type="button" className="pill" onClick={() => setShowAll((value) => !value)}>
            {showAll ? 'Only what is used' : 'All categories'}
          </button>
        }
      >
        <label className="block max-w-xs">
          <span className="field-label">Monthly income</span>
          <input
            className="field tnum"
            type="number"
            min="0"
            step="100"
            inputMode="decimal"
            value={income || ''}
            placeholder="Not set"
            onChange={(event) => {
              const value = Number(event.target.value);
              onUpdate({ monthlyIncome: Number.isFinite(value) && value > 0 ? value : 0 });
            }}
          />
        </label>

        <div className="-mx-1 mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px] sm:min-w-[520px]">
            <thead>
              <tr className="text-[9.5px] uppercase tracking-[0.11em] text-white/35">
                <th className="px-2 py-2 text-left font-medium">Category</th>
                <th className="px-2 py-2 text-right font-medium">Spent</th>
                <th className="px-2 py-2 text-right font-medium">Budget</th>
                <th className="px-2 py-2 text-right font-medium">Left</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const left = row.budget > 0 ? row.budget - row.spent : null;
                return (
                  <tr key={row.id} className="border-t border-white/5">
                    <td className="px-2 py-1.5">
                      <span className="flex items-center gap-1.5 text-white/75">
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: categoryColor(row.id) }}
                        />
                        <span className="truncate">{row.label}</span>
                      </span>
                    </td>
                    <td className="tnum px-2 py-1.5 text-right text-white/60">{money(row.spent, currency)}</td>
                    <td className="px-2 py-1.5 text-right">
                      <input
                        className="field tnum ml-auto w-[76px] px-2 py-1 text-right text-[12px] sm:w-[92px]"
                        type="number"
                        min="0"
                        step="50"
                        inputMode="decimal"
                        value={row.budget || ''}
                        placeholder="—"
                        aria-label={`${row.label} budget`}
                        onChange={(event) => {
                          const amount = Number(event.target.value);
                          const budgets = { ...(settings.budgets ?? {}) };
                          if (!event.target.value.trim() || !Number.isFinite(amount) || amount <= 0) delete budgets[row.id];
                          else budgets[row.id] = amount;
                          onUpdate({ budgets });
                        }}
                      />
                    </td>
                    <td
                      className={`tnum px-2 py-1.5 text-right ${
                        left === null ? 'text-white/25' : left < 0 ? 'text-rose-200' : 'text-emerald-200/80'
                      }`}
                    >
                      {left === null ? '—' : money(left, currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {topBySpend.length > 0 && (
        <Card
          title="What if"
          hint="Drag a category down to see what that would save over a month like this one. It is a hypothetical, and stays one — nothing is written to the ledger."
          action={
            <span className="chip">
              <TrendingDown size={11} />
              {cutTotal > 0 ? `saves ${moneyInt(cutTotal, currency)}` : 'no change yet'}
            </span>
          }
        >
          <ul className="space-y-4">
            {topBySpend.map((row) => {
              const cut = cuts[row.id] ?? 0;
              return (
                <li key={row.id}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[12.5px] text-white/75">{row.label}</span>
                    <span className="tnum shrink-0 text-[11.5px] text-white/40">
                      {money(row.spent, currency)} · cut {cut}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="60"
                    step="5"
                    value={cut}
                    aria-label={`Cut ${row.label} by`}
                    className="mt-1.5 w-full accent-violet-400"
                    onChange={(event) => setCuts((previousCuts) => ({ ...previousCuts, [row.id]: Number(event.target.value) }))}
                  />
                </li>
              );
            })}
          </ul>
          <p className="tnum mt-3 border-t border-white/8 pt-3 text-[12.5px] text-white/60">
            {cutTotal > 0
              ? `${money(spent, currency)} spent, ${money(projected, currency)} if these cuts held for a month like this one.`
              : 'Move a slider to see a hypothetical saving.'}
          </p>
        </Card>
      )}

      <Card
        title="Where last month ended"
        hint={`${monthLabel(previousMonth)} against the same budgets. A surplus is shown, never silently added to this month.`}
      >
        {!previousBudget ? (
          <Empty>
            No budgets were set, so there is nothing to compare {monthLabel(previousMonth)} with. Set one above.
          </Empty>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Figure label="Spent" value={money(previousBudget.totalSpent, currency)} />
              <Figure label="Budgeted" value={money(previousBudget.totalBudget, currency)} />
              <Figure
                label={previousBudget.remaining >= 0 ? 'Finished under' : 'Finished over'}
                value={money(Math.abs(previousBudget.remaining), currency)}
              />
            </div>
            <ul className="mt-3 divide-y divide-white/5">
              {previousBudget.rows
                .filter((row) => row.remaining > 0)
                .map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2 py-1.5 text-[12px]">
                    <span className="truncate text-white/60">{row.label}</span>
                    <span className="tnum shrink-0 text-emerald-200/80">{money(row.remaining, currency)} spare</span>
                  </li>
                ))}
            </ul>
            <p className="mt-2 text-[10.5px] leading-relaxed text-white/30">
              Carry-over is not applied automatically: the budget you set is the budget for every month. If you want
              last month's surplus added, raise this month's number.
            </p>
          </>
        )}
      </Card>

      <p className="flex items-center gap-1.5 px-1 text-[11px] text-white/25">
        <Target size={11} className="shrink-0" />
        Your numbers stay on this device.
        <InfoTip text="Spent is this month's purchases and fees; statement rows win over sheet rows where they cover the same day. Income and budgets are your own numbers, stored on this device and in the profile export. The app never infers either from the ledger." />
      </p>
    </div>
  );
}

function analysisMonth(view: ReturnType<typeof analyse>, fallback: string): string {
  return view.months[0]?.month ?? fallback;
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">{label}</p>
      <p className="tnum mt-1 text-[14px] font-semibold text-white/85">{value}</p>
      {note && <p className="mt-0.5 text-[10.5px] text-white/30">{note}</p>}
    </div>
  );
}
