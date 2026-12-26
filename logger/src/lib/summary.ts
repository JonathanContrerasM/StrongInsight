import type { Muscle } from '../../../src/model/types';
import { nameKey } from '../../../src/ingest/sources';
import { durationSec, volumeKg, type ExerciseMode, type LoggedSet, type WorkoutDoc } from '../model';
import { compareSession, type Comparison } from './compare';
import { exerciseSessions, setsBefore, type LibraryEntry } from './library';
import { e1rm, liveRecords, type RecordKind } from './records';

export type ExerciseSummary = {
  name: string;
  mode: ExerciseMode;
  workingSets: number;
  best: LoggedSet | null;
  records: RecordKind[];
  /** This exercise against the last session that had it; null the first time. */
  versusLast: Comparison | null;
};

export type WorkoutSummary = {
  /** 1 for the first workout ever logged or imported. */
  number: number;
  /** Which workout of its Monday-to-Sunday week this was. */
  ofWeek: number;
  seconds: number | null;
  volumeKg: number;
  sets: number;
  reps: number;
  /** Mean over the working sets that have one; null when none do. */
  rpe: number | null;
  /** Record-setting sets, counted once each. */
  records: number;
  exercises: ExerciseSummary[];
  /** Working sets per main muscle, most first. */
  muscles: Array<{ muscle: Muscle; sets: number }>;
};

/** The set to show for an exercise: strongest by estimated 1RM, else heaviest, else most reps, time or distance. */
export function bestSet(sets: readonly LoggedSet[], mode: ExerciseMode): LoggedSet | null {
  const rank = (s: LoggedSet): number[] =>
    mode === 'time'
      ? [s.seconds ?? 0, s.weightKg ?? 0]
      : mode === 'distance'
        ? [s.distanceKm ?? 0, -(s.seconds ?? 0)]
        : [e1rm(s.weightKg, s.reps) ?? s.weightKg ?? 0, s.weightKg ?? 0, s.reps ?? 0];
  let best: LoggedSet | null = null;
  for (const s of sets) {
    if (s.type === 'warmup') continue;
    if (!best) {
      best = s;
      continue;
    }
    const a = rank(s);
    const b = rank(best);
    const k = a.findIndex((v, i) => v !== b[i]);
    if (k >= 0 && (a[k] as number) > (b[k] as number)) best = s;
  }
  return best;
}

function weekStart(iso: string): number {
  const d = new Date(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
}

export function summarize(w: WorkoutDoc, workouts: readonly WorkoutDoc[], library: readonly LibraryEntry[]): WorkoutSummary {
  const before = workouts.filter((x) => x.id !== w.id && x.startedAt < w.startedAt);
  const week = weekStart(w.startedAt);
  const muscleOf = new Map(library.map((l) => [nameKey(l.name), l.primaryMuscle]));
  const muscles = new Map<Muscle, number>();
  let records = 0;
  let reps = 0;
  const rpes: number[] = [];

  // An exercise done twice in one workout is one line, as it is in the history.
  const blocks = new Map<string, { name: string; mode: ExerciseMode; sets: LoggedSet[] }>();
  for (const e of w.exercises) {
    const block = blocks.get(nameKey(e.name)) ?? { name: e.name, mode: e.mode ?? 'reps', sets: [] };
    // Everything saved was done; imports do not always say so.
    block.sets.push(...e.sets.map((s) => ({ ...s, done: true })));
    blocks.set(nameKey(e.name), block);
  }

  const exercises = [...blocks.entries()].map(([key, { name, mode, sets }]): ExerciseSummary => {
    const working = sets.filter((s) => s.type !== 'warmup');
    const hits = liveRecords(setsBefore(before, name, w.startedAt), sets, mode);
    records += hits.filter((h) => h.length > 0).length;
    for (const s of working) {
      reps += s.reps ?? 0;
      if (s.rpe !== null) rpes.push(s.rpe);
    }
    const muscle = muscleOf.get(key) ?? 'unknown';
    if (muscle !== 'unknown' && working.length > 0) muscles.set(muscle, (muscles.get(muscle) ?? 0) + working.length);
    // Whole session against whole session: `full` is the figure to compare with here.
    const versus = compareSession(sets, exerciseSessions(before, name).map((s) => s.sets), mode, 'last');
    return {
      name,
      mode,
      workingSets: working.length,
      best: bestSet(sets, mode),
      records: [...new Set(hits.flat())],
      versusLast: versus && versus.now > 0 ? { ...versus, change: versus.now / versus.full - 1 } : null,
    };
  });

  return {
    number: before.length + 1,
    ofWeek: before.filter((x) => weekStart(x.startedAt) === week).length + 1,
    seconds: durationSec(w),
    volumeKg: volumeKg(w),
    sets: exercises.reduce((n, e) => n + e.workingSets, 0),
    reps,
    rpe: rpes.length > 0 ? rpes.reduce((a, b) => a + b, 0) / rpes.length : null,
    records,
    exercises,
    muscles: [...muscles].map(([muscle, sets]) => ({ muscle, sets })).sort((a, b) => b.sets - a.sets),
  };
}
