import type { ExerciseMode, LoggedSet } from '../model';

/**
 * How an exercise is going against earlier sessions, while it is being logged.
 *
 * A half-finished exercise always loses to a whole one, so the comparison is
 * made at the same point: two sets in, against the first two sets of before.
 * Warm-ups never count.
 */

export type Metric = 'volume' | 'reps' | 'time' | 'distance';
export type Baseline = 'last' | 'average';
/** Recent enough to be about the lifter of today, not of three years ago. */
export const AVERAGE_OVER = 10;

const working = (sets: readonly LoggedSet[]) => sets.filter((s) => s.type !== 'warmup');

export function amount(sets: readonly LoggedSet[], metric: Metric): number {
  return working(sets).reduce((sum, s) => {
    if (metric === 'volume') return sum + (s.weightKg ?? 0) * (s.reps ?? 0);
    if (metric === 'reps') return sum + (s.reps ?? 0);
    if (metric === 'time') return sum + (s.seconds ?? 0);
    return sum + (s.distanceKm ?? 0);
  }, 0);
}

/** Kilos where there is a load; reps for bodyweight work, where volume would read as zero. */
export function metricFor(mode: ExerciseMode, sets: readonly LoggedSet[]): Metric {
  if (mode !== 'reps') return mode;
  return amount(sets, 'volume') > 0 ? 'volume' : 'reps';
}

export type Comparison = {
  metric: Metric;
  /** Working sets ticked so far, and what they add up to. */
  sets: number;
  now: number;
  /** The baseline after the same number of sets, and over its whole session. */
  samePoint: number;
  full: number;
  /** now against samePoint, as a fraction; null before the first set. */
  change: number | null;
  /** Sessions the baseline is made of. */
  sessions: number;
};

/** `earlier` is each past session's sets, newest first. Null when there is nothing to compare with. */
export function compareSession(
  current: readonly LoggedSet[],
  earlier: ReadonlyArray<readonly LoggedSet[]>,
  mode: ExerciseMode,
  baseline: Baseline,
): Comparison | null {
  const done = working(current).filter((s) => s.done);
  const metric = metricFor(mode, done.length > 0 ? done : (earlier[0] ?? []));
  const pool = earlier
    .slice(0, baseline === 'last' ? 1 : AVERAGE_OVER)
    .map(working)
    .filter((sets) => amount(sets, metric) > 0);
  if (pool.length === 0) return null;
  const mean = (of: (sets: LoggedSet[]) => number) => pool.reduce((sum, sets) => sum + of(sets), 0) / pool.length;
  const now = amount(done, metric);
  const samePoint = mean((sets) => amount(sets.slice(0, done.length), metric));
  return {
    metric,
    sets: done.length,
    now,
    samePoint,
    full: mean((sets) => amount(sets, metric)),
    change: done.length > 0 && samePoint > 0 ? now / samePoint - 1 : null,
    sessions: pool.length,
  };
}
