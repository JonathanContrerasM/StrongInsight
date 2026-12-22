import type { Equipment, Muscle } from '../../../src/model/types';
import { guessMeta } from '../../../src/meta/guessMeta';
import { nameKey } from '../../../src/ingest/sources';
import type { CustomExercise, ExerciseMode, LoggedSet, WorkoutDoc } from '../model';
import raw from '../data/catalogue.json';

/**
 * The exercise library the picker searches: what you have actually done, what
 * you defined yourself, and a built-in catalogue underneath.
 *
 * The catalogue is free-exercise-db (public domain), reduced to names, equipment
 * and muscles by scripts/build-catalogue.mjs. Your own spellings always win: an
 * imported "Bench Press (Barbell)" is never renamed to match a catalogue entry.
 */

export type LibraryEntry = {
  name: string;
  equipment: Equipment;
  primaryMuscle: Muscle;
  /** 'yours' = you have logged it or defined it. */
  origin: 'yours' | 'catalogue';
  /** Workouts it appears in. */
  uses: number;
  /** ISO instant it was last trained, or null. */
  lastAt: string | null;
};

type CatalogueRow = { name: string; equipment: Equipment; primary: Muscle; secondary: Muscle[] };
export const CATALOGUE = raw as CatalogueRow[];

export function buildLibrary(workouts: readonly WorkoutDoc[], custom: readonly CustomExercise[]): LibraryEntry[] {
  const mine = new Map<string, LibraryEntry>();
  const customByKey = new Map(custom.map((c) => [nameKey(c.name), c]));

  const ensure = (name: string): LibraryEntry => {
    const key = nameKey(name);
    let entry = mine.get(key);
    if (!entry) {
      const own = customByKey.get(key);
      // The user's own choice wins field by field; where they left one at
      // "unknown" (an exercise typed in mid-workout is saved that way), the
      // guess from the name still counts.
      const guess = guessMeta(name);
      const known = <T extends string>(mine: T | undefined, guessed: T): T => (mine && mine !== 'unknown' ? mine : guessed);
      entry = {
        name,
        equipment: known(own?.equipment, guess.equipment),
        primaryMuscle: known(own?.primaryMuscle, guess.primaryMuscle),
        origin: 'yours',
        uses: 0,
        lastAt: null,
      };
      mine.set(key, entry);
    }
    return entry;
  };

  for (const c of custom) ensure(c.name);
  for (const w of workouts) {
    const seen = new Set<string>();
    for (const e of w.exercises) {
      const entry = ensure(e.name);
      if (seen.has(entry.name)) continue;
      seen.add(entry.name);
      entry.uses++;
      if (entry.lastAt === null || w.startedAt > entry.lastAt) entry.lastAt = w.startedAt;
    }
  }

  const out = [...mine.values()].sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
  for (const c of CATALOGUE) {
    if (mine.has(nameKey(c.name))) continue;
    out.push({ name: c.name, equipment: c.equipment, primaryMuscle: c.primary, origin: 'catalogue', uses: 0, lastAt: null });
  }
  return out;
}

/** Every query word must appear somewhere in the name, in any order. */
export function searchLibrary(library: readonly LibraryEntry[], query: string, limit = 60): LibraryEntry[] {
  const words = query.split(/\s+/).map(nameKey).filter(Boolean);
  const out: LibraryEntry[] = [];
  for (const e of library) {
    const hay = nameKey(e.name);
    if (words.every((w) => hay.includes(w))) {
      out.push(e);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/**
 * The sets of the most recent earlier workout that contained this exercise:
 * the "previous" column. Warm-ups are kept so the rows line up one-to-one with
 * a session that repeats the same structure.
 */
export function previousSets(
  workouts: readonly WorkoutDoc[],
  name: string,
  before: string,
  excludeId?: string,
): LoggedSet[] {
  const key = nameKey(name);
  for (let i = workouts.length - 1; i >= 0; i--) {
    const w = workouts[i] as WorkoutDoc;
    if (w.id === excludeId || w.startedAt >= before) continue;
    const sets = w.exercises.filter((e) => nameKey(e.name) === key).flatMap((e) => e.sets);
    if (sets.length > 0) return sets;
  }
  return [];
}

/**
 * How a lift is measured, before the user says otherwise: the way it was logged
 * last time, and failing that what its name suggests (a plank is timed, a run
 * is a distance).
 */
export function modeFor(workouts: readonly WorkoutDoc[], name: string): ExerciseMode {
  const key = nameKey(name);
  for (let i = workouts.length - 1; i >= 0; i--) {
    const hit = (workouts[i] as WorkoutDoc).exercises.find((e) => nameKey(e.name) === key);
    if (!hit) continue;
    if (hit.mode) return hit.mode;
    // Logged with reps: that settles it. A block with no reps and no mode says
    // nothing (accounts imported before modes existed), so the name decides.
    if (hit.sets.some((s) => (s.reps ?? 0) > 0)) return 'reps';
    break;
  }
  const guess = guessMeta(name).loadType;
  return guess === 'duration' ? 'time' : guess === 'distance' ? 'distance' : 'reps';
}

/** Every set of a lift before a given moment, oldest first: what a live record is judged against. */
export function setsBefore(workouts: readonly WorkoutDoc[], name: string, before: string, excludeId?: string): LoggedSet[] {
  const key = nameKey(name);
  const out: LoggedSet[] = [];
  for (const w of workouts) {
    if (w.id === excludeId || w.startedAt >= before) continue;
    for (const e of w.exercises) if (nameKey(e.name) === key) out.push(...e.sets);
  }
  return out;
}

export type ExerciseSession = { workoutId: string; title: string; startedAt: string; mode: ExerciseMode; sets: LoggedSet[] };

/** Every session a lift appears in, newest first. */
export function exerciseSessions(workouts: readonly WorkoutDoc[], name: string): ExerciseSession[] {
  const key = nameKey(name);
  const out: ExerciseSession[] = [];
  for (let i = workouts.length - 1; i >= 0; i--) {
    const w = workouts[i] as WorkoutDoc;
    const blocks = w.exercises.filter((e) => nameKey(e.name) === key);
    if (blocks.length === 0) continue;
    out.push({
      workoutId: w.id,
      title: w.title,
      startedAt: w.startedAt,
      mode: blocks[0]?.mode ?? 'reps',
      sets: blocks.flatMap((b) => b.sets),
    });
  }
  return out;
}
