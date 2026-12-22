import { useState, type ReactNode } from 'react';
import { Pin } from 'lucide-react';
import type { Analysis } from '../lib/analytics';
import { WEEKDAY_LABELS } from '../lib/analytics';
import type { Subscription } from '../lib/subscriptions';
import type { CategoryId } from '../lib/types';
import { CATEGORY_BY_ID } from '../lib/catalog';
import { dayLabel, money, moneyInt, percent, weekdayName } from '../lib/format';
import { Card, Dot, Empty } from './ui';
import { Bars, Columns } from './Charts';
import { PinHeader, PinNotice, Pinnable, usePinNotice } from './Pinnable';
import { BREAKDOWN_WIDGETS, labelsFor } from '../lib/widgets';

const LABELS = labelsFor(BREAKDOWN_WIDGETS);

interface Props {
  analysis: Analysis;
  subscriptions: Subscription[];
  currency: string;
  /** Breakdown cards pinned with a long press, stored in settings. */
  pinned: string[];
  /** Breakdown widgets the user switched off in Settings. */
  hidden: string[];
  onTogglePin: (id: string) => void;
  onMerchant: (key: string) => void;
  onCategory: (id: CategoryId) => void;
  onCategorise: (merchantKey: string) => void;
}

export function Breakdown({
  analysis,
  subscriptions,
  currency,
  pinned,
  hidden,
  onTogglePin,
  onMerchant,
  onCategory,
  onCategorise,
}: Props) {
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = usePinNotice();
  const categories = analysis.categories.filter((category) => category.total > 0);
  const merchants = showAll ? analysis.merchants : analysis.merchants.slice(0, 14);
  const pinnedSet = new Set(pinned);
  const hiddenSet = new Set(hidden);

  const weekdayBars = WEEKDAY_LABELS.map((label, index) => ({
    label: label.slice(0, 3),
    value: analysis.weekdayTotals[index],
    color: index === 0 || index === 6 ? 'rgba(240,171,252,0.9)' : undefined,
    title: `${weekdayName(index)} · ${money(analysis.weekdayTotals[index], currency)} across ${analysis.weekdayCounts[index]} payments`,
  }));

  const bucketBars = analysis.buckets.map((bucket) => ({
    label: bucket.label,
    value: bucket.total,
    title: `${bucket.label} · ${money(bucket.total, currency)}`,
  }));

  const maxChange = Math.max(...analysis.changes.map((row) => Math.abs(row.delta)), 1);

  const blocks: Record<string, ReactNode> = {
    'bd-categories': (
      <Card title="Categories" className="h-full" hint="Sorted by spend. Open one to see the payments that make it.">
        {categories.length === 0 ? (
          <Empty>No payments counted in this period.</Empty>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {categories.map((category) => (
              <button
                key={category.id}
                type="button"
                onClick={() => onCategory(category.id)}
                className="row-hover rounded-2xl border border-white/7 bg-white/[0.02] p-4 text-left"
              >
                <div className="flex items-center gap-2">
                  <Dot color={category.color} />
                  <span className="truncate text-[12.5px] font-medium text-white/75">{category.label}</span>
                </div>
                <p className="tnum mt-2.5 text-[20px] font-semibold tracking-tight text-white">
                  {moneyInt(category.total, currency)}
                </p>
                <div className="meter mt-2.5">
                  <span
                    style={{
                      width: `${Math.max(category.share * 100, 2)}%`,
                      background: `linear-gradient(90deg, ${category.color}, ${category.color}88)`,
                    }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-white/35">
                  <span>{percent(category.share)} of spend</span>
                  <span className="tnum">
                    {category.count} pmt · {money(category.avg, currency)} avg
                  </span>
                </div>
                <p className="mt-2 truncate text-[11.5px] text-white/40">
                  {category.top.map((entry) => entry.name).join(' · ')}
                </p>
              </button>
            ))}
          </div>
        )}
      </Card>
    ),

    'bd-changes': analysis.changes.length > 0 ? (
      <Card
        title="What changed"
        className="h-full"
        hint={`${analysis.month === 'all' ? 'This period' : new Date(analysis.month + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'long' })} against the month before.`}
      >
        <ul className="space-y-2.5">
          {analysis.changes.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => onCategory(row.id)}
                className="row-hover w-full rounded-lg px-1 py-1 text-left"
                title={`Open ${row.label} payments`}
              >
                <div className="flex items-center justify-between gap-2 text-[12.5px]">
                  <span className="flex items-center gap-2">
                    <Dot color={row.color} />
                    <span className="text-white/70">{row.label}</span>
                  </span>
                  <span className="tnum shrink-0 text-white/45">
                    {moneyInt(row.current, currency)}
                    <span className={row.delta > 0 ? 'text-rose-200/80' : 'text-emerald-200/80'}>
                      {' '}
                      {row.delta > 0 ? '+' : '−'}
                      {moneyInt(Math.abs(row.delta), currency)}
                    </span>
                  </span>
                </div>
                <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-white/6">
                  <span
                    style={{
                      width: `${(Math.abs(row.delta) / maxChange) * 100}%`,
                      background: row.delta > 0 ? '#fb7185' : '#34d399',
                    }}
                  />
                </div>
                <p className="mt-0.5 text-[10.5px] text-white/30">was {moneyInt(row.previous, currency)}</p>
              </button>
            </li>
          ))}
        </ul>
      </Card>
    ) : null,

    'bd-subscriptions': (
      <Card
        title="Repeat charges"
        className="h-full"
        hint="Steady interval and steady amount — the pattern a subscription makes. Next date is the observed cadence."
      >
        {subscriptions.length === 0 ? (
          <Empty>No subscription-like pattern in the data yet (three or more charges at a steady interval).</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {subscriptions.map((subscription) => (
              <li key={subscription.key}>
                <button
                  type="button"
                  onClick={() => onMerchant(subscription.key)}
                  className="row-hover flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-1 py-2.5 text-left"
                  title={`Open every ${subscription.name} charge`}
                >
                  <Dot color={subscription.color} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-white/80">{subscription.name}</span>
                    <span className="block text-[10.5px] text-white/35">
                      {subscription.cadence} · {subscription.count} charges · last {dayLabel(subscription.lastDay)} ·
                      next ≈ {dayLabel(subscription.nextDue)}
                    </span>
                  </span>
                  {Math.abs(subscription.priceChange) >= 0.5 && (
                    <span
                      className={`chip shrink-0 text-[9.5px] ${
                        subscription.priceChange > 0
                          ? 'border-rose-400/30 bg-rose-400/10 text-rose-200'
                          : 'border-emerald-300/25 bg-emerald-300/5 text-emerald-200/80'
                      }`}
                    >
                      {subscription.priceChange > 0 ? '+' : '−'}
                      {money(Math.abs(subscription.priceChange), currency)} vs usual
                    </span>
                  )}
                  <span className="tnum shrink-0 text-right">
                    <span className="block text-[12.5px] text-white/80">{moneyInt(subscription.monthlyCost, currency)}</span>
                    <span className="block text-[10px] text-white/30">a month</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    ),

    'bd-weekday': (
      <Card title="By weekday" className="h-full" hint="Spend per day of the week in this period." delay={40}>
        <Columns bars={weekdayBars} currency={currency} height={140} />
        <p className="mt-3 text-[11.5px] leading-snug text-white/35">{weekendLine(analysis, currency)}</p>
      </Card>
    ),

    'bd-time': (
      <Card
        title="By time of day"
        className="h-full"
        hint={
          analysis.timedCount > 0
            ? `${analysis.timedCount} of ${analysis.count} payments carry a time`
            : 'statements record dates, not times'
        }
        delay={80}
      >
        <Columns bars={bucketBars} currency={currency} height={140} />
        <p className="mt-3 text-[11.5px] leading-snug text-white/35">
          {analysis.timedCount === 0
            ? 'Only captured alerts carry a time, so the split is not computed rather than guessed.'
            : 'Only payments with a timestamp are included here.'}
        </p>
      </Card>
    ),

    'bd-habits': (
      <Card
        title="Repeat habits"
        className="h-full"
        hint="Merchants you return to at least every 12 days — monthly figures are this pace, not a prediction."
        delay={40}
      >
        {analysis.recurring.length === 0 ? (
          <Empty>No merchant repeats often enough in this period.</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {analysis.recurring.slice(0, 8).map((merchant) => (
              <li key={merchant.key}>
                <button
                  type="button"
                  onClick={() => onMerchant(merchant.key)}
                  className="row-hover flex w-full items-center justify-between gap-3 rounded-lg px-1.5 py-2.5 text-left"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Dot color={CATEGORY_BY_ID[merchant.category]?.color ?? '#64748b'} />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] text-white/80">{merchant.name}</span>
                      <span className="block text-[11px] text-white/35">
                        every {merchant.avgGapDays ? merchant.avgGapDays.toFixed(1) : '—'} days · {merchant.count}{' '}
                        payments · {money(merchant.avg, currency)} typical
                      </span>
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-right">
                    <span className="block text-[12.5px] font-medium text-white/80">
                      {moneyInt(merchant.monthlyEstimate, currency)}
                    </span>
                    <span className="block text-[10.5px] text-white/30">per month</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    ),

    'bd-merchants': (
      <Card
        title="Every merchant"
        className="h-full"
        hint="Tap the category to change it — the whole history follows."
        delay={40}
        action={
          analysis.merchants.length > 14 ? (
            <button type="button" className="pill" onClick={() => setShowAll((value) => !value)}>
              {showAll ? 'Show fewer' : `Show all ${analysis.merchants.length}`}
            </button>
          ) : undefined
        }
      >
        {merchants.length === 0 ? (
          <Empty>No merchants yet.</Empty>
        ) : (
          <div className="-mx-1 overflow-x-auto">
            {/* Phone keeps merchant, category and total; counts and the typical
              * payment size appear from tablet width up. */}
            <table className="w-full border-collapse text-left sm:min-w-[520px]">
              <thead>
                <tr className="text-[10px] uppercase tracking-[0.11em] text-white/30">
                  <th className="px-1.5 pb-2 font-medium">Merchant</th>
                  <th className="px-1.5 pb-2 font-medium">Category</th>
                  <th className="hidden px-1.5 pb-2 text-right font-medium sm:table-cell">Pmts</th>
                  <th className="hidden px-1.5 pb-2 text-right font-medium sm:table-cell">Typical</th>
                  <th className="px-1.5 pb-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                {merchants.map((merchant) => {
                  const category = CATEGORY_BY_ID[merchant.category];
                  return (
                    <tr key={merchant.key} className="border-t border-white/5">
                      <td className="max-w-[200px] px-1.5 py-2">
                        <button
                          type="button"
                          onClick={() => onMerchant(merchant.key)}
                          className="block w-full truncate text-left text-[12.5px] text-white/80 hover:text-white"
                        >
                          {merchant.name}
                        </button>
                      </td>
                      <td className="px-1.5 py-2">
                        <button
                          type="button"
                          onClick={() => onCategorise(merchant.key)}
                          className="chip transition hover:border-white/25"
                          title="Change this merchant's category"
                        >
                          <Dot color={category?.color ?? '#64748b'} />
                          {category?.short ?? 'Unsorted'}
                        </button>
                      </td>
                      <td className="tnum hidden px-1.5 py-2 text-right text-[12px] text-white/45 sm:table-cell">
                        {merchant.count}
                      </td>
                      <td className="tnum hidden px-1.5 py-2 text-right text-[12px] text-white/45 sm:table-cell">
                        {money(merchant.avg, currency)}
                      </td>
                      <td className="tnum px-1.5 py-2 text-right text-[12.5px] font-medium text-white/85">
                        {money(merchant.total, currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    ),

    'bd-concentration': (
      <Card title="Concentration" className="h-full" hint="How much of the total a few merchants carry." delay={40}>
        {analysis.merchants.length === 0 ? (
          <Empty>Nothing counted.</Empty>
        ) : (
          <>
            <Bars
              currency={currency}
              onSelect={onMerchant}
              rows={analysis.merchants.slice(0, 6).map((merchant) => ({
                key: merchant.key,
                label: merchant.name,
                value: merchant.total,
                color: CATEGORY_BY_ID[merchant.category]?.color ?? '#64748b',
                meta: `${percent(analysis.total > 0 ? merchant.total / analysis.total : 0)} of all spend`,
              }))}
            />
            <p className="mt-3 text-[11.5px] text-white/35">
              The top five are {percent(analysis.concentration)} of the total; the rest is{' '}
              {moneyInt(Math.max(analysis.total * (1 - analysis.concentration), 0), currency)} across{' '}
              {Math.max(analysis.merchants.length - 5, 0)} other merchants.
            </p>
          </>
        )}
      </Card>
    ),
  };

  /** A row of the default layout, minus whatever has been pinned out of it. */
  function row(ids: string[], columns: string) {
    const shown = ids.filter((id) => blocks[id] && !pinnedSet.has(id) && !hiddenSet.has(id));
    if (shown.length === 0) return null;
    return (
      <div className={shown.length > 1 ? columns : ''}>
        {shown.map((id) => (
          <Pinnable
            key={id}
            id={id}
            label={LABELS[id] ?? id}
            pinned={false}
            onToggle={(widgetId) => onTogglePin(widgetId)}
            onNotice={setNotice}
            className={shown.length > 1 ? 'h-full' : ''}
          >
            {blocks[id]}
          </Pinnable>
        ))}
      </div>
    );
  }

  const pinnedWidgets = pinned.filter((id) => blocks[id] && !hiddenSet.has(id));

  return (
    <div className="space-y-4 sm:space-y-5">
      {pinnedWidgets.length > 0 && (
        <section className="space-y-3">
          <PinHeader count={pinnedWidgets.length} />
          <div className={`grid gap-4 sm:gap-5 ${pinnedWidgets.length > 1 ? 'xl:grid-cols-2' : ''}`}>
            {pinnedWidgets.map((id) => (
              <Pinnable
                key={`pin-${id}`}
                id={id}
                label={LABELS[id] ?? id}
                pinned
                onToggle={(widgetId) => onTogglePin(widgetId)}
                onNotice={setNotice}
              >
                {blocks[id]}
              </Pinnable>
            ))}
          </div>
        </section>
      )}

      {pinnedWidgets.length === 0 && (
        <p className="flex items-center gap-1.5 px-1 text-[11.5px] text-white/30">
          <Pin size={11} />
          Hold any card to pin it to the top of this screen.
        </p>
      )}

      {row(['bd-categories'], '')}
      {row(['bd-changes'], '')}
      {row(['bd-subscriptions'], '')}
      {row(['bd-weekday', 'bd-time'], 'grid gap-4 sm:gap-5 xl:grid-cols-2')}
      {row(['bd-habits'], '')}
      {row(['bd-merchants'], '')}
      {row(['bd-concentration'], '')}

      <PinNotice message={notice} />
    </div>
  );
}

function weekendLine(analysis: Analysis, currency: string): string {
  const weekend = analysis.weekdayTotals[0] + analysis.weekdayTotals[6];
  const week = analysis.weekdayTotals.slice(1, 6).reduce((a, b) => a + b, 0);
  if (weekend === 0 && week === 0) return 'No weekday pattern yet.';
  const perWeekendDay = weekend / 2;
  const perWeekDay = week / 5;
  if (perWeekDay === 0) return `Weekend days carry ${moneyInt(perWeekendDay, currency)} on average.`;
  const ratio = perWeekendDay / perWeekDay;
  return `A weekend day runs ${ratio.toFixed(1)}× a weekday on average (${moneyInt(perWeekendDay, currency)} vs ${moneyInt(perWeekDay, currency)}).`;
}
