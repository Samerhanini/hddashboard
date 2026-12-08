'use client';

import { periodFor, shiftAnchor, todayYmd, type Period, type PeriodKind } from '@/lib/period';

/** Week / Month (/ All time) switch with ‹ › arrows and a jump back to now. */
export default function PeriodPicker({ kind, anchor, onChange, allowAll = false }: {
  kind: PeriodKind;
  anchor: string;
  onChange: (kind: PeriodKind, anchor: string) => void;
  allowAll?: boolean;
}) {
  const p: Period = periodFor(kind, anchor);
  const today = todayYmd();
  const isNow = kind === 'all' || (today >= p.from && today <= p.to);
  const kinds: { k: PeriodKind; label: string }[] = [
    ...(allowAll ? [{ k: 'all' as const, label: 'All time' }] : []),
    { k: 'week', label: 'Week' },
    { k: 'month', label: 'Month' },
  ];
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
          <button type="button" className="pt-period-arrow" aria-label={`Previous ${kind}`} onClick={() => onChange(kind, shiftAnchor(kind, anchor, -1))}>‹</button>
          <span className="pt-period-label">{p.label}</span>
          <button type="button" className="pt-period-arrow" aria-label={`Next ${kind}`} onClick={() => onChange(kind, shiftAnchor(kind, anchor, 1))}>›</button>
          {!isNow && <button type="button" className="pt-period-now" onClick={() => onChange(kind, today)}>{kind === 'week' ? 'This week' : 'This month'}</button>}
        </div>
      )}
    </div>
  );
}
