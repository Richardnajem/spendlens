import { X, type LucideIcon } from 'lucide-react';

export interface MoreDestination {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  active?: boolean;
  badge?: number;
}

export interface MoreAction {
  label: string;
  hint: string;
  icon: LucideIcon;
  onSelect: () => void;
  badge?: number;
}

/**
 * The phone's "More" sheet. Eight tabs in a 411 dp bar left 51 dp per label —
 * this keeps four primary screens on the bar and everything else one tap away,
 * at a size a thumb can actually hit.
 */
export function MobileMore({
  open,
  destinations,
  actions,
  onPick,
  onClose,
}: {
  open: boolean;
  destinations: MoreDestination[];
  actions: MoreAction[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <>
      <button
        type="button"
        className="sheet-scrim"
        aria-label="Close the menu"
        onClick={onClose}
      />
      <div className="sheet-panel" role="dialog" aria-label="More sections">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
        <div className="mb-2 flex items-center justify-between px-1">
          <p className="eyebrow">More</p>
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/10 text-white/60"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-1.5">
          {destinations.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onPick(item.id);
                  onClose();
                }}
                className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
                  item.active
                    ? 'border-violet-300/40 bg-violet-400/15'
                    : 'border-white/8 bg-white/[0.03] active:bg-white/[0.07]'
                }`}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/6 text-white/80">
                  <Icon size={17} strokeWidth={1.8} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium text-white/90">{item.label}</span>
                  <span className="block truncate text-[11.5px] text-white/40">{item.hint}</span>
                </span>
                {item.badge ? (
                  <span className="rounded-full bg-rose-400/20 px-2 py-0.5 text-[10.5px] font-semibold text-rose-200">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {actions.length > 0 && (
          <>
            <p className="eyebrow mt-4 px-1">Actions</p>
            <div className="mt-2 space-y-1.5">
              {actions.map((action) => {
                const Icon = action.icon;
                return (
                  <button
                    key={action.label}
                    type="button"
                    onClick={() => {
                      action.onSelect();
                      onClose();
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.03] px-3.5 py-3 text-left active:bg-white/[0.07]"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/6 text-white/80">
                      <Icon size={17} strokeWidth={1.8} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-medium text-white/90">{action.label}</span>
                      <span className="block truncate text-[11.5px] text-white/40">{action.hint}</span>
                    </span>
                    {action.badge ? (
                      <span className="rounded-full bg-rose-400/20 px-2 py-0.5 text-[10.5px] font-semibold text-rose-200">
                        {action.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </>
  );
}
