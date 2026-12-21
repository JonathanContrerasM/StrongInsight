import type { ExerciseMode, LoggedSet } from '../model';

/**
 * Records, judged live while logging.
 *
 * The rules mirror StrongInsight's so the badge shown in the gym is the record
 * the analysis will later count: a heavier load, a higher estimated 1RM, or
 * more reps at a load already lifted. An exercise's first ever session sets
 * none -- there is nothing to beat -- and warm-ups never count.
 */

export type RecordKind = 'load' | 'e1rm' | 'reps' | 'time' | 'distance';

export const RECORD_LABEL: Record<RecordKind, string> = {
  load: 'heaviest load',
  e1rm: 'best estimated 1RM',
  reps: 'most reps at this load',
  time: 'longest time',
  distance: 'longest distance',
};

/** Epley, on 12 reps or fewer; a single is its own 1RM. Null where the formula is fiction. */
export function e1rm(weightKg: number | null, reps: number | null): number | null {
  if (weightKg === null || reps === null || weightKg <= 0 || reps < 1 || reps > 12) return null;
  return reps === 1 ? weightKg : weightKg * (1 + reps / 30);
}

type Bests = {
  seen: boolean;
  load: number;
  e1rm: number;
  /** Most reps at each load, keyed to half a kilo; bodyweight (no load) is key 0. */
  reps: Map<number, number>;
  time: number;
  distance: number;
};

const key = (kg: number | null) => Math.round((kg ?? 0) * 2);

function absorb(b: Bests, s: LoggedSet): void {
  b.seen = true;
  if (s.weightKg !== null && s.weightKg > b.load && (s.reps ?? 0) > 0) b.load = s.weightKg;
  const est = e1rm(s.weightKg, s.reps);
  if (est !== null && est > b.e1rm) b.e1rm = est;
  if (s.reps !== null && s.reps > (b.reps.get(key(s.weightKg)) ?? 0)) b.reps.set(key(s.weightKg), s.reps);
  if (s.seconds !== null && s.seconds > b.time) b.time = s.seconds;
  if ((s.distanceKm ?? null) !== null && (s.distanceKm as number) > b.distance) b.distance = s.distanceKm as number;
}

/**
 * For each set of an exercise being logged, the records it sets (empty for
 * most). `history` is every earlier set of the exercise; the sets ticked so far
 * this session count as history for the ones after them.
 */
export function liveRecords(history: readonly LoggedSet[], sets: readonly LoggedSet[], mode: ExerciseMode): RecordKind[][] {
  const b: Bests = { seen: false, load: 0, e1rm: 0, reps: new Map(), time: 0, distance: 0 };
  for (const s of history) if (s.type !== 'warmup') absorb(b, s);
  const hadHistory = b.seen;

  return sets.map((s) => {
    if (!s.done || s.type === 'warmup') return [];
    const out: RecordKind[] = [];
    if (hadHistory) {
      if (mode === 'reps') {
        if (s.weightKg !== null && (s.reps ?? 0) > 0 && s.weightKg > b.load && b.load > 0) out.push('load');
        const est = e1rm(s.weightKg, s.reps);
        if (est !== null && b.e1rm > 0 && est > b.e1rm + 1e-9) out.push('e1rm');
        // Only at a load done before: the first set at a new load is a load record, not a reps one.
        const before = b.reps.get(key(s.weightKg));
        if (before !== undefined && s.reps !== null && s.reps > before) out.push('reps');
      } else if (mode === 'time') {
        if (s.seconds !== null && b.time > 0 && s.seconds > b.time) out.push('time');
      } else if ((s.distanceKm ?? null) !== null && b.distance > 0 && (s.distanceKm as number) > b.distance) {
        out.push('distance');
      }
    }
    absorb(b, s);
    return out;
  });
}
