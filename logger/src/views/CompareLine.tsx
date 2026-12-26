import { useMemo } from 'react';
import { Badge, SegmentedControl } from '../../../src/ui/primitives';
import type { WeightUnit } from '../../../src/model/types';
import type { ExerciseMode, LoggedSet } from '../model';
import { compareSession, type Baseline, type Metric } from '../lib/compare';
import { clock, distanceText, toUnit } from '../lib/units';

export function amountText(n: number, metric: Metric, unit: WeightUnit): string {
  if (metric === 'volume') return Math.round(toUnit(n, unit)).toLocaleString('en-US') + ' ' + unit;
  if (metric === 'reps') return Math.round(n) + ' reps';
  return metric === 'time' ? clock(n) : distanceText(n, unit);
}

/** "+7%", "−3%" or "same", green only when it is up: a lighter day is not an error. */
export function ChangeBadge({ change }: { change: number }) {
  const pct = Math.round(change * 100);
  return (
    <Badge tone={pct > 0 ? 'good' : 'neutral'} className="num shrink-0">
      {pct === 0 ? 'same' : (pct > 0 ? '+' : '−') + Math.abs(pct) + '%'}
    </Badge>
  );
}

const BASELINE_KEY = 'stronglog:baseline';
export function loadBaseline(): Baseline {
  try {
    return localStorage.getItem(BASELINE_KEY) === 'average' ? 'average' : 'last';
  } catch {
    return 'last';
  }
}
export function storeBaseline(b: Baseline): void {
  try {
    localStorage.setItem(BASELINE_KEY, b);
  } catch {
    /* the choice lasts until the page closes */
  }
}

/** This exercise so far against last time or the recent average, at the same number of sets. */
export function CompareLine({
  sets,
  earlier,
  mode,
  unit,
  baseline,
  onBaseline,
}: {
  sets: readonly LoggedSet[];
  earlier: ReadonlyArray<readonly LoggedSet[]>;
  mode: ExerciseMode;
  unit: WeightUnit;
  baseline: Baseline;
  onBaseline: (b: Baseline) => void;
}) {
  const c = useMemo(() => compareSession(sets, earlier, mode, baseline), [sets, earlier, mode, baseline]);
  if (!c) return null;
  const count = (n: number) => n + (n === 1 ? ' set' : ' sets');
  const who = baseline === 'last' ? 'Last time' : c.sessions === 1 ? 'Average (1 session)' : 'Average of ' + c.sessions;
  return (
    <div className="mx-3 mt-1 rounded-md bg-sunken px-2.5 py-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="num min-w-0 flex-1 truncate text-sm font-semibold text-ink">
          {c.sets === 0 ? <span className="hud-label">To beat</span> : amountText(c.now, c.metric, unit)}
        </span>
        {c.change !== null && <ChangeBadge change={c.change} />}
        <SegmentedControl
          label="Compare with"
          value={baseline}
          options={[
            { value: 'last', label: 'Last' },
            { value: 'average', label: 'Average' },
          ]}
          onChange={onBaseline}
        />
      </div>
      <p className="mt-1 text-dim">
        {who}: {c.sets > 0 && <>{amountText(c.samePoint, c.metric, unit)} after {count(c.sets)}, </>}
        {amountText(c.full, c.metric, unit)} in total
      </p>
    </div>
  );
}
