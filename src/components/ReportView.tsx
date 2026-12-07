import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { Analysis } from '../lib/analytics';
import type { BudgetSummary } from '../lib/budgets';
import type { Subscription } from '../lib/subscriptions';
import { dayLabelFull, money, monthLabel } from '../lib/format';

/**
 * A one-page monthly report built from exactly the figures on screen. Print or
 * "Save as PDF" from the browser/Electron print dialog; the print stylesheet
 * hides the app behind it.
 */
export function ReportView({
  analysis,
  budget,
  subscriptions,
  currency,
  statementCount,
  onClose,
}: {
  analysis: Analysis;
  budget: BudgetSummary | null;
  subscriptions: Subscription[];
  currency: string;
  statementCount: number;
  onClose: () => void;
}) {
  const month = analysis.month === 'all' ? 'All time' : monthLabel(analysis.month);

  return createPortal(
    <div className="report-overlay safe-top fixed inset-0 z-50 overflow-auto bg-black/70 p-4 backdrop-blur-sm print:static print:bg-white print:p-0">
      <div className="report-sheet mx-auto max-w-3xl rounded-3xl bg-[#0b0d16] p-7 text-white shadow-2xl print:max-w-none print:rounded-none print:bg-white print:p-0 print:text-black">
        <div className="mb-5 flex items-start justify-between gap-4 print:hidden">
          <div>
            <p className="eyebrow">Monthly report</p>
            <p className="mt-1 text-[12px] text-white/40">Print or save as PDF — it is the same figures, nothing extra.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" onClick={() => window.print()}>
              Print / Save PDF
            </button>
            <button type="button" className="btn px-2.5 py-2" onClick={onClose} aria-label="Close report">
              <X size={16} />
            </button>
          </div>
        </div>

        <header className="border-b border-white/10 pb-4 print:border-black/15">
          <h1 className="text-2xl font-semibold tracking-tight">SpendLens · {month}</h1>
          <p className="mt-1 text-[12px] text-white/45 print:text-black/60">
            {analysis.count} payments · {analysis.firstDay ? `${dayLabelFull(analysis.firstDay)} → ${dayLabelFull(analysis.lastDay ?? analysis.firstDay)}` : 'no rows'} ·{' '}
            {statementCount} verified statements
          </p>
        </header>

        <section className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Figure label="Spent" value={money(analysis.total, currency)} />
          <Figure label="Refunds" value={money(analysis.refundTotal, currency)} />
          <Figure label="Net" value={money(analysis.net, currency)} />
          <Figure label="Card payments" value={money(analysis.paymentTotal, currency)} note="settlement, not income" />
        </section>

        <section className="mt-6">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40 print:text-black/60">
            By category
          </h2>
          <table className="mt-2 w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="text-white/40 print:text-black/60">
                <th className="border-b border-white/10 py-1.5 font-medium print:border-black/20">Category</th>
                <th className="border-b border-white/10 py-1.5 text-right font-medium print:border-black/20">Spent</th>
                <th className="border-b border-white/10 py-1.5 text-right font-medium print:border-black/20">Share</th>
                {budget && <th className="border-b border-white/10 py-1.5 text-right font-medium print:border-black/20">Budget</th>}
              </tr>
            </thead>
            <tbody>
              {analysis.categories.map((category) => {
                const row = budget?.rows.find((entry) => entry.id === category.id);
                return (
                  <tr key={category.id} className="border-b border-white/5 print:border-black/10">
                    <td className="py-1.5">{category.label}</td>
                    <td className="tnum py-1.5 text-right">{money(category.total, currency)}</td>
                    <td className="tnum py-1.5 text-right">{(category.share * 100).toFixed(0)}%</td>
                    {budget && <td className="tnum py-1.5 text-right">{row ? money(row.budget, currency) : '—'}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section className="mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40 print:text-black/60">
              Top merchants
            </h2>
            <ul className="mt-2 space-y-1 text-[12px]">
              {analysis.topMerchants.slice(0, 8).map((merchant) => (
                <li key={merchant.key} className="flex justify-between gap-2 border-b border-white/5 py-1 print:border-black/10">
                  <span className="truncate">{merchant.name}</span>
                  <span className="tnum">{money(merchant.total, currency)}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40 print:text-black/60">
              Repeat charges
            </h2>
            {subscriptions.length === 0 ? (
              <p className="mt-2 text-[12px] text-white/40 print:text-black/60">None detected.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-[12px]">
                {subscriptions.slice(0, 8).map((subscription) => (
                  <li key={subscription.key} className="flex justify-between gap-2 border-b border-white/5 py-1 print:border-black/10">
                    <span className="truncate">
                      {subscription.name} <span className="opacity-50">· {subscription.cadence}</span>
                    </span>
                    <span className="tnum">{money(subscription.monthlyCost, currency)}/mo</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {budget && (
          <section className="mt-6">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40 print:text-black/60">
              Budget
            </h2>
            <p className="mt-2 text-[12px]">
              {money(budget.totalSpent, currency)} of {money(budget.totalBudget, currency)} used ·{' '}
              {budget.remaining >= 0
                ? `${money(budget.remaining, currency)} left`
                : `${money(Math.abs(budget.remaining), currency)} over`}
            </p>
            <ul className="mt-2 space-y-1 text-[12px]">
              {budget.rows.map((row) => (
                <li key={row.id} className="flex justify-between gap-2 border-b border-white/5 py-1 print:border-black/10">
                  <span className="truncate">{row.label}</span>
                  <span className="tnum">
                    {money(row.spent, currency)} / {money(row.budget, currency)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="mt-7 border-t border-white/10 pt-3 text-[10.5px] leading-relaxed text-white/35 print:border-black/20 print:text-black/60">
          Amounts are what the card statements and the sheet record. Declined attempts are excluded and stated
          separately. Refunds are money returned, card payments are settlement of the card bill, not income. Repeat
          charges are the observed cadence, not a forecast. Generated {new Date().toLocaleString('en-GB')}.
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.12em] text-white/35 print:text-black/60">{label}</p>
      <p className="tnum mt-1 text-[16px] font-semibold">{value}</p>
      {note && <p className="text-[10px] text-white/30 print:text-black/50">{note}</p>}
    </div>
  );
}
