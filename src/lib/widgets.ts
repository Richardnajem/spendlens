/**
 * The cards a screen offers for pinning. The id is what `settings.pinnedWidgets`
 * / `settings.pinnedBreakdown` store, so ids must stay stable: renaming one
 * silently unpins that card on every device that had it pinned.
 */
export interface WidgetDef {
  id: string;
  label: string;
}

export const OVERVIEW_WIDGETS: WidgetDef[] = [
  { id: 'total', label: 'Total spent' },
  { id: 'kpis', label: 'Key numbers' },
  { id: 'receipt', label: 'Receipt reader' },
  { id: 'budget', label: 'Budget pacing' },
  { id: 'money', label: 'Money in and out' },
  { id: 'daily', label: 'Daily spend' },
  { id: 'categories', label: 'Where it goes' },
  { id: 'merchants', label: 'Top merchants' },
  { id: 'insights', label: 'What the data says' },
  { id: 'attention', label: 'Worth a look' },
];

export const BREAKDOWN_WIDGETS: WidgetDef[] = [
  { id: 'bd-categories', label: 'Categories' },
  { id: 'bd-changes', label: 'What changed' },
  { id: 'bd-subscriptions', label: 'Repeat charges' },
  { id: 'bd-weekday', label: 'By weekday' },
  { id: 'bd-time', label: 'By time of day' },
  { id: 'bd-habits', label: 'Repeat habits' },
  { id: 'bd-merchants', label: 'Every merchant' },
  { id: 'bd-concentration', label: 'Concentration' },
];

/** Id → label for one screen, for the pin toast and the Settings list. */
export function labelsFor(widgets: WidgetDef[]): Record<string, string> {
  return Object.fromEntries(widgets.map((widget) => [widget.id, widget.label]));
}
