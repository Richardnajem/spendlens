import { useMemo } from 'react';
import { ArrowUpRight, Sparkles, TriangleAlert } from 'lucide-react';
import type { Analysis } from '../lib/analytics';
import { dailySeries } from '../lib/analytics';
import type { BudgetSummary } from '../lib/budgets';
import type { CategoryId } from '../lib/types';
import { CATEGORY_BY_ID } from '../lib/catalog';
import { dayLabel, money, moneyInt, percent } from '../lib/format';
import { BigMoney, Card, Delta, Dot, Empty } from './ui';
import { Bars, Columns, Donut, Sparkline } from './Charts';

interface Props {
  analysis: Analysis;
  budget: BudgetSummary | null;
  currency: string;
  monthlyIncome: number;
  monthLabelText: string;
  budgetMonthLabel: string;
  statementSummary: { count: number; first: string | null; last: string | null } | null;
  onMerchant: (key: string) => void;
  onCategory: (id: CategoryId) => void;
  onCategorise: (merchantKey: string) => void;
  onEditBudgets: () => void;
  onOpenReview: () => void;
}

export function Overview({
  analysis,
  budget,
  currency,
  monthlyIncome,
  monthLabelText,
  budgetMonthLabel,
  statementSummary,
  onMerchant,
  onCategory,
  onCategorise,
  onEditBudgets,
  onOpenReview,
}: Props) {
  const series = useMemo(() => dailySeries(analysis.counted), [analysis.counted]);

  const bars = useMemo(() => {
    if (series.length === 0) return [];
    if (series.length <= 70) {
      return series.map((point) => ({
        label: dayLabel(point.day),
        value: point.total,
        title: `${dayLabel(point.day)} · ${money(point.total, currency)}`,
      }));
    }
    const chunk = Math.ceil(series.length / 60);
    const grouped: Array<{ label: string; value: number; title: string }> = [];
    for (let i = 0; i < series.length; i += chunk) {
      const slice = series.slice(i, i + chunk);
      const value = slice.reduce((sum, point) => sum + point.total, 0);
      grouped.push({
        label: dayLabel(slice[0].day),
        value,
        title: `${dayLabel(slice[0].day)} – ${dayLabel(slice[slice.length - 1].day)} · ${money(value, currency)}`,
      });
    }
    return grouped;
  }, [series, currency]);

  const topCategories = analysis.categories.filter((c) => c.total > 0).slice(0, 6);
  const spendCategories = analysis.categories.filter((c) => c.total > 0);
  const uncategorisedValue = analysis.uncategorised.reduce((sum, merchant) => sum + merchant.total, 0);

  return (
    <div className="space-y-4 sm:space-y-5">
      <Card
        tint
        className="overflow-hidden"
        title="Total spent"
        hint={`${monthLabelText} · ${analysis.count} payment${analysis.count === 1 ? '' : 's'} on ${analysis.dayCount} day${analysis.dayCount === 1 ? '' : 's'}`}
        action={analysis.deltaPct !== null ? <Delta value={analysis.deltaPct} /> : undefined}
      >
        <BigMoney value={analysis.total} currency={currency} />

        {analysis.previousMonthLabel && (
          <p className="mt-2 text-[12.5px] text-white/45">
            {analysis.previousMonthTotal !== null
              ? `Against ${moneyInt(analysis.previousMonthTotal, currency)} in ${analysis.previousMonthLabel}`
              : `No comparable spend in ${analysis.previousMonthLabel}`}
          </p>
        )}

        <div className="mt-5 grid grid-cols-3 gap-3 border-t border-white/6 pt-4">
          <div>
            <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Per day</p>
            <p className="tnum mt-1 text-[14px] font-semibold text-white/85">{moneyInt(analysis.avgPerDay, currency)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Average</p>
            <p className="tnum mt-1 text-[14px] font-semibold text-white/85">{money(analysis.avgPerTxn, currency)}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Largest</p>
            <p className="tnum mt-1 truncate text-[14px] font-semibold text-white/85">
              {analysis.largest ? moneyInt(analysis.largest.amount, currency) : '—'}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <Sparkline
            values={series.map((point) => point.total)}
            labels={series.length ? [dayLabel(series[0].day), dayLabel(series[series.length - 1].day)] : undefined}
            currency={currency}
            height={58}
          />
        </div>

        {statementSummary && (
          <p className="mt-2 text-[10.5px] text-white/30">
            {statementSummary.count} bank statements verified
            {statementSummary.first && statementSummary.last
              ? ` · ${dayLabel(statementSummary.first)} → ${dayLabel(statementSummary.last)}`
              : ''}{' '}
            · statements win for the dates they cover
          </p>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi
          delay={40}
          label="Most frequent"
          value={analysis.merchants.slice().sort((a, b) => b.count - a.count)[0]?.name ?? '—'}
          sub={`${analysis.merchants.slice().sort((a, b) => b.count - a.count)[0]?.count ?? 0} payments`}
        />
        <Kpi
          delay={80}
          label="Top category"
          value={analysis.categories[0]?.label ?? '—'}
          sub={analysis.categories[0] ? `${percent(analysis.categories[0].share)} of spend` : 'no spend counted'}
        />
        <Kpi
          delay={120}
          label="Refunds back"
          value={analysis.refundTotal > 0 ? moneyInt(analysis.refundTotal, currency) : '—'}
          sub={analysis.refunds.length > 0 ? `${analysis.refunds.length} refunds · net ${moneyInt(analysis.net, currency)}` : 'none this period'}
        />
        <Kpi
          delay={160}
          label="Needs a category"
          value={String(analysis.uncategorised.length)}
          sub={analysis.uncategorised.length ? `${moneyInt(uncategorisedValue, currency)} unsorted` : 'everything sorted'}
        />
      </div>

      {/* ------------------------------------------------------- plan + money */}
      <div className="grid gap-4 sm:gap-5 xl:grid-cols-[1.25fr_1fr]">
        <Card
          title="Budget pacing"
          hint={
            budget
              ? `${moneyInt(budget.totalSpent, currency)} of ${moneyInt(budget.totalBudget, currency)} used in ${budgetMonthLabel} · ${budget.daysLeft} day${budget.daysLeft === 1 ? '' : 's'} left`
              : 'Set a monthly figure per category and this tracks the pace, not just the total.'
          }
          action={
            <button type="button" className="pill" onClick={onEditBudgets}>
              {budget ? 'Edit' : 'Set budgets'}
            </button>
          }
          delay={40}
        >
          {budget ? (
            <>
              <div className="h-2 overflow-hidden rounded-full bg-white/8">
                <span
                  className="block h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(budget.pct * 100, 100)}%`,
                    background:
                      budget.pct > 1
                        ? 'linear-gradient(90deg,#fb7185,#f43f5e)'
                        : 'linear-gradient(90deg,#a78bfa,#22d3ee)',
                  }}
                />
              </div>
              <p className="mt-2 text-[12px] text-white/55">
                {budget.remaining >= 0
                  ? `${money(budget.remaining, currency)} left`
                  : `${money(Math.abs(budget.remaining), currency)} over`}
                {budget.safePerDay > 0 && ` · ${money(budget.safePerDay, currency)} a day to stay inside`}
              </p>
              <ul className="mt-3 space-y-2">
                {budget.rows.slice(0, 4).map((row) => (
                  <li key={row.id}>
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="flex min-w-0 items-center gap-2">
                        <Dot color={row.color} />
                        <span className="truncate text-white/70">{row.label}</span>
                        <span
                          className={`chip shrink-0 text-[9.5px] ${
                            row.status === 'over'
                              ? 'border-rose-400/30 bg-rose-400/10 text-rose-200'
                              : row.status === 'ahead'
                                ? 'border-amber-300/25 bg-amber-300/10 text-amber-100'
                                : 'border-emerald-300/20 bg-emerald-300/5 text-emerald-200/80'
                          }`}
                        >
                          {row.status}
                        </span>
                      </span>
                      <span className="tnum shrink-0 text-white/45">
                        {moneyInt(row.spent, currency)} / {moneyInt(row.budget, currency)}
                      </span>
                    </div>
                    <div className="meter mt-1.5 h-1">
                      <span
                        style={{
                          width: `${Math.min(row.pct * 100, 100)}%`,
                          background: row.status === 'over' ? '#fb7185' : row.color,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              {budget.rows.length > 4 && (
                <p className="mt-2 text-[11px] text-white/30">+{budget.rows.length - 4} more categories budgeted</p>
              )}
            </>
          ) : (
            <Empty>No budgets yet — open Settings ▸ Budgets and set one per category.</Empty>
          )}
        </Card>

        <Card title="Money in and out" hint="Refunds are money back; card payments settle the bill, they are not income." delay={80}>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Spent</p>
              <p className="tnum mt-1 text-[15px] font-semibold text-white/90">{moneyInt(analysis.total, currency)}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Refunded</p>
              <p className="tnum mt-1 text-[15px] font-semibold text-emerald-200/90">
                {moneyInt(analysis.refundTotal, currency)}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Net spend</p>
              <p className="tnum mt-1 text-[15px] font-semibold text-white/90">{moneyInt(analysis.net, currency)}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Card payments</p>
              <p className="tnum mt-1 text-[15px] font-semibold text-white/50">{moneyInt(analysis.paymentTotal, currency)}</p>
            </div>
          </div>

          {monthlyIncome > 0 && analysis.month !== 'all' && (
            <div className="mt-3 border-t border-white/6 pt-2.5">
              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className="text-white/45">Income you entered</span>
                <span className="tnum text-white/70">{moneyInt(monthlyIncome, currency)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px]">
                <span className="text-white/45">Left after net spend</span>
                <span className={`tnum ${monthlyIncome - analysis.net >= 0 ? 'text-emerald-200/85' : 'text-rose-200/85'}`}>
                  {monthlyIncome - analysis.net >= 0
                    ? moneyInt(monthlyIncome - analysis.net, currency)
                    : `${moneyInt(Math.abs(monthlyIncome - analysis.net), currency)} over`}
                </span>
              </div>
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-white/30">
                {percent(Math.min(analysis.net / monthlyIncome, 1))} of that income is net spend. The figure is exactly
                what you typed in Settings — it is not read from the bank.
              </p>
            </div>
          )}

          {analysis.refunds.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-white/6 pt-2">
              {analysis.refunds.slice(0, 3).map((txn) => (
                <li key={txn.id} className="flex justify-between gap-2 text-[11.5px]">
                  <span className="truncate text-white/55">
                    {dayLabel(txn.day)} · {txn.merchant}
                  </span>
                  <span className="tnum shrink-0 text-emerald-200/70">+{money(txn.amount, currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* ------------------------------------------------------------- charts */}
      <div className="grid gap-4 sm:gap-5 xl:grid-cols-[1.55fr_1fr]">
        <Card
          title="Daily spend"
          hint={`${analysis.dayCount} active days · peak ${moneyInt(Math.max(...series.map((p) => p.total), 0), currency)}`}
          delay={60}
        >
          {bars.length ? <Columns bars={bars} currency={currency} height={150} /> : <Empty>No payments in this period.</Empty>}
        </Card>

        <Card title="Where it goes" hint="Every counted payment, by category." delay={100}>
          {topCategories.length ? (
            <div className="flex flex-col items-center gap-5 sm:flex-row">
              <Donut
                segments={topCategories.map((c) => ({ value: c.total, color: c.color, label: c.label }))}
                centerTop="total"
                centerBottom={moneyInt(analysis.total, currency)}
                currency={currency}
                size={150}
              />
              <ul className="w-full min-w-0 space-y-2">
                {topCategories.slice(0, 5).map((category) => (
                  <li key={category.id}>
                    <button
                      type="button"
                      onClick={() => onCategory(category.id)}
                      className="row-hover flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left"
                    >
                      <Dot color={category.color} />
                      <span className="min-w-0 flex-1 truncate text-[12.5px] text-white/70">{category.label}</span>
                      <span className="tnum text-[12px] font-medium text-white/85">{percent(category.share)}</span>
                      <span className="tnum w-[74px] text-right text-[11.5px] text-white/40">
                        {moneyInt(category.total, currency)}
                      </span>
                    </button>
                  </li>
                ))}
                <li className="pt-1">
                  <button type="button" onClick={() => onCategory(spendCategories[0]?.id ?? 'dining')} className="text-[11.5px] text-violet-200/80 hover:text-violet-100">
                    {spendCategories.length > 5 ? `${spendCategories.length - 5} more categories` : 'Open the breakdown'} →
                  </button>
                </li>
              </ul>
            </div>
          ) : (
            <Empty>No categories yet.</Empty>
          )}
        </Card>
      </div>

      {/* ------------------------------------------------- merchants + notes */}
      <div className="grid gap-4 sm:gap-5 xl:grid-cols-2">
        <Card
          title="Top merchants"
          hint="Tap a merchant to see every payment behind it."
          delay={60}
          action={<ArrowUpRight size={15} className="text-white/25" />}
        >
          {analysis.topMerchants.length ? (
            <Bars
              currency={currency}
              onSelect={onMerchant}
              rows={analysis.topMerchants.map((merchant) => ({
                key: merchant.key,
                label: merchant.name,
                value: merchant.total,
                color: CATEGORY_BY_ID[merchant.category]?.color ?? '#64748b',
                meta: `${merchant.count} payment${merchant.count === 1 ? '' : 's'} · ${CATEGORY_BY_ID[merchant.category]?.short ?? 'Unsorted'}`,
              }))}
            />
          ) : (
            <Empty>No counted payments yet.</Empty>
          )}
        </Card>

        <Card title="What the data says" hint="Written from the rows on screen — no estimates." delay={100}>
          <ul className="space-y-3">
            {analysis.insights.map((line) => (
              <li key={line} className="flex gap-2.5">
                <Sparkles size={14} className="mt-0.5 shrink-0 text-violet-300/80" />
                <span className="text-[13px] leading-relaxed text-white/65">{line}</span>
              </li>
            ))}
            {analysis.insights.length === 0 && <Empty>Nothing to report for this period.</Empty>}
          </ul>
        </Card>
      </div>

      {/* ------------------------------------------------------------ attention */}
      <Card
        title="Worth a look"
        hint="Rows the data itself flags — excluded money, unnamed merchants and outliers."
        delay={60}
        action={
          <button type="button" className="pill" onClick={onOpenReview}>
            Open review
          </button>
        }
      >
        <div className="grid gap-5 md:grid-cols-3">
          <section>
            <h3 className="text-[11px] font-medium uppercase tracking-[0.12em] text-white/35">Declined attempts</h3>
            {analysis.declined.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-white/35">None in this period.</p>
            ) : (
              <>
                <p className="tnum mt-1 text-[17px] font-semibold text-rose-200">
                  {money(analysis.declinedTotal, currency)}
                </p>
                <p className="text-[11px] text-white/35">refused by the bank · not in the totals</p>
                <ul className="mt-2 space-y-1.5">
                  {analysis.declined.map((txn) => (
                    <li key={txn.id} className="flex justify-between gap-2 text-[12px]">
                      <span className="truncate text-white/60">{txn.merchant}</span>
                      <span className="tnum shrink-0 text-white/40">{money(txn.amount, currency)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section>
            <h3 className="text-[11px] font-medium uppercase tracking-[0.12em] text-white/35">Needs a category</h3>
            {analysis.uncategorised.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-white/35">Every merchant is sorted.</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {analysis.uncategorised.slice(0, 5).map((merchant) => (
                  <li key={merchant.key}>
                    <button
                      type="button"
                      onClick={() => onCategorise(merchant.key)}
                      className="row-hover flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-1.5 text-left"
                    >
                      <span className="truncate text-[12.5px] text-amber-100/85">{merchant.name}</span>
                      <span className="tnum shrink-0 text-[11.5px] text-white/40">{money(merchant.total, currency)}</span>
                    </button>
                  </li>
                ))}
                {analysis.uncategorised.length > 5 && (
                  <li className="px-1.5 text-[11.5px] text-white/35">+{analysis.uncategorised.length - 5} more</li>
                )}
              </ul>
            )}
          </section>

          <section>
            <h3 className="text-[11px] font-medium uppercase tracking-[0.12em] text-white/35">Outliers</h3>
            {analysis.outliers.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-white/35">Nothing far from its own pattern.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {analysis.outliers.slice(0, 4).map((txn) => (
                  <li key={txn.id} className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <TriangleAlert size={11} className="shrink-0 text-amber-300/70" />
                      <span className="truncate text-white/60">{txn.merchant}</span>
                    </span>
                    <span className="tnum shrink-0 text-white/45">{money(txn.amount, currency)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </Card>
    </div>
  );
}

function Kpi({ label, value, sub, delay }: { label: string; value: string; sub: string; delay: number }) {
  return (
    <div className="glass rise p-4" style={{ animationDelay: `${delay}ms` }}>
      <p className="text-[10px] font-medium uppercase tracking-[0.13em] text-white/35">{label}</p>
      <p className="mt-2 truncate text-[15px] font-semibold text-white/90">{value}</p>
      <p className="mt-0.5 truncate text-[11.5px] text-white/40">{sub}</p>
    </div>
  );
}
