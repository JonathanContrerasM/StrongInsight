import type { Equipment, Muscle, WeightUnit } from '../../src/model/types';

/**
 * What StrongLog stores.
 *
 * A workout is ONE document: its exercises and sets travel together. That is
 * what makes saving atomic, syncing "latest edit of this workout wins", and the
 * hand-off to StrongInsight a plain walk over the list. Weights are kilograms
 * everywhere, exactly as in StrongInsight; the unit is a display concern.
 */

export const SET_TYPES = ['normal', 'warmup', 'drop', 'failure'] as const;
export type SetType = (typeof SET_TYPES)[number];

export type LoggedSet = {
  type: SetType;
  /** null = not recorded (a bodyweight set), never 0-by-default. */
  weightKg: number | null;
  reps: number | null;
  rpe: number | null;
  /** Held or timed work. */
  seconds: number | null;
  /** Kilometres, for distance work. Absent on sets saved before distance existed: read it as null. */
  distanceKm?: number | null;
  /** Ticked off while logging. Only ticked sets survive "Finish". */
  done: boolean;
};

/** What a set of this exercise is measured in: load and reps, time held, or distance covered. */
export const EXERCISE_MODES = ['reps', 'time', 'distance'] as const;
export type ExerciseMode = (typeof EXERCISE_MODES)[number];

export type LoggedExercise = {
  name: string;
  notes: string;
  sets: LoggedSet[];
  /** Absent means 'reps'. */
  mode?: ExerciseMode;
  /**
   * Supersetted with the exercise that FOLLOWS it. A superset is a run of
   * exercises linked this way, so reordering or removing one never leaves a
   * dangling group number to repair.
   */
  linkNext?: boolean;
};

export type WorkoutDoc = {
  /** A UUID. Imported workouts derive theirs from the source, so a re-import overwrites. */
  id: string;
  title: string;
  /** ISO instants. */
  startedAt: string;
  endedAt: string | null;
  notes: string;
  exercises: LoggedExercise[];
  source: 'logged' | 'import';
  updatedAt: string;
};

export type Profile = {
  displayName: string;
  unit: WeightUnit;
  /** Rest countdown started when a set is ticked. 0 = off. */
  restSeconds: number;
};

export const DEFAULT_PROFILE: Profile = { displayName: '', unit: 'kg', restSeconds: 120 };

/**
 * A planned session: which exercises, and how many sets of which type. It holds
 * no weights -- those come from the last time each lift was done, so a routine
 * never goes stale.
 */
export type Routine = {
  id: string;
  name: string;
  exercises: Array<{ name: string; notes: string; sets: SetType[]; mode?: ExerciseMode; linkNext?: boolean }>;
  /** '' = not in a folder. */
  folder?: string;
  updatedAt: string;
};

/** One weigh-in. `date` is a local calendar day, YYYY-MM-DD, as in StrongInsight. */
export type BodyweightEntry = { date: string; kg: number };

/** An exercise the user defined or corrected. Catalogue entries are not stored per user. */
export type CustomExercise = {
  name: string;
  equipment: Equipment;
  primaryMuscle: Muscle;
};

export type User = { id: string; email: string };

export function emptySet(type: SetType = 'normal'): LoggedSet {
  return { type, weightKg: null, reps: null, rpe: null, seconds: null, distanceKm: null, done: false };
}

/** Sets that count: everything but warm-ups. */
export function workingSets(w: WorkoutDoc): number {
  let n = 0;
  for (const e of w.exercises) for (const s of e.sets) if (s.type !== 'warmup') n++;
  return n;
}

/** Plain external volume in kg: weight x reps. Bodyweight is StrongInsight's job. */
export function volumeKg(w: WorkoutDoc): number {
  let v = 0;
  for (const e of w.exercises) for (const s of e.sets) v += (s.weightKg ?? 0) * (s.reps ?? 0);
  return v;
}

export function durationSec(w: WorkoutDoc): number | null {
  if (!w.endedAt) return null;
  const d = (new Date(w.endedAt).getTime() - new Date(w.startedAt).getTime()) / 1000;
  return d > 0 ? d : null;
}

/**
 * Which superset each exercise belongs to, numbered from 0 in order, or null
 * for an exercise on its own. A link on the last exercise points at nothing and
 * is ignored.
 */
export function supersetGroups(exercises: ReadonlyArray<{ linkNext?: boolean }>): Array<number | null> {
  const out: Array<number | null> = exercises.map(() => null);
  let group = -1;
  for (let i = 0; i < exercises.length; i++) {
    const linkedBefore = i > 0 && exercises[i - 1]?.linkNext === true;
    const linkedAfter = exercises[i]?.linkNext === true && i < exercises.length - 1;
    if (!linkedBefore && !linkedAfter) continue;
    if (!linkedBefore) group++;
    out[i] = group;
  }
  return out;
}
