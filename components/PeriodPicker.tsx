'use client';

import { periodFor, shiftAnchor, todayYmd, type Period, type PeriodKind } from '@/lib/period';

const LABELS: Record<PeriodKind, string> = { all: 'All time', week: 'Week', month: 'Month', weeks: 'Weekly', months: 'Monthly' };
const NOW: Record<PeriodKind, string> = { all: '', week: 'This week', month: 'This month', weeks: 'Latest weeks', months: 'This year' };
const UNIT: Record<PeriodKind, string> = { all: '', week: 'week', month: 'month', weeks: '12 weeks', months: 'year' };

/** Period switch with ‹ › arrows and a jump back to now. `kinds` picks the buttons (default Week / Month). */
export default function PeriodPicker({ kind, anchor, onChange, allowAll = false, kinds: only }: {
  kind: PeriodKind;
  anchor: string;
  onChange: (kind: PeriodKind, anchor: string) => void;
  allowAll?: boolean;
  kinds?: PeriodKind[];
}) {
  const p: Period = periodFor(kind, anchor);
  const today = todayYmd();
  const isNow = kind === 'all' || (today >= p.from && today <= p.to);
  const kinds: { k: PeriodKind; label: string }[] = (only || [...(allowAll ? ['all' as const] : []), 'week' as const, 'month' as const]).map((k) => ({ k, label: LABELS[k] }));
  return (
    <div className="pt-period">
      <div className="pt-period-kinds" role="tablist" aria-label="Period">
        {kinds.map(({ k, label }) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k}
            className={'pt-period-kind' + (kind === k ? ' pt-period-kind-on' : '')}
            onClick={() => onChange(k, anchor)}>{label}</button>
        ))}
      </div>
      {kind !== 'all' && (
        <div className="pt-period-nav">
          <button type="button" className="pt-period-arrow" aria-label={`Previous ${UNIT[kind]}`} onClick={() => onChange(kind, shiftAnchor(kind, anchor, -1))}>‹</button>
          <span className="pt-period-label">{p.label}</span>
          <button type="button" className="pt-period-arrow" aria-label={`Next ${UNIT[kind]}`} onClick={() => onChange(kind, shiftAnchor(kind, anchor, 1))}>›</button>
          {!isNow && <button type="button" className="pt-period-now" onClick={() => onChange(kind, today)}>{NOW[kind]}</button>}
        </div>
      )}
    </div>
  );
}
