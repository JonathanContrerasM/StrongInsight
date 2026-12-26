import {
  SET_TYPES,
  emptySet,
  supersetGroups,
  type ExerciseMode,
  type LoggedExercise,
  type LoggedSet,
  type Routine,
  type WorkoutDoc,
} from '../model';

/**
 * The workout being logged right now, and every change that can be made to it.
 *
 * Pure functions over a plain object, so the screen is a thin shell and the
 * rules -- what "Finish" keeps, what a new set starts from -- are testable
 * without a browser. The object is small and is written to localStorage on
 * every change: a reload, a crash or a dead battery mid-session loses nothing.
 */
export type ActiveWorkout = {
  id: string;
  title: string;
  startedAt: string;
  notes: string;
  exercises: LoggedExercise[];
  /** Set when an already-saved workout was reopened: its end time and origin are kept. */
  editing: { endedAt: string | null; source: WorkoutDoc['source'] } | null;
};

/** Strong's own habit, kept so the two histories read alike. */
export function defaultTitle(at: Date): string {
  const h = at.getHours();
  const part = h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 22 ? 'Evening' : 'Night';
  return part + ' Workout';
}

export function startWorkout(id: string, now: Date): ActiveWorkout {
  return { id, title: defaultTitle(now), startedAt: now.toISOString(), notes: '', exercises: [], editing: null };
}

/** A session laid out from a routine: its exercises and set types, every set empty. */
export function startFromRoutine(id: string, now: Date, routine: Routine): ActiveWorkout {
  return {
    id,
    title: routine.name,
    startedAt: now.toISOString(),
    notes: '',
    exercises: routine.exercises.map((e) => ({
      name: e.name,
      notes: e.notes,
      ...(e.mode ? { mode: e.mode } : {}),
      ...(e.linkNext ? { linkNext: true } : {}),
      sets: (e.sets.length > 0 ? e.sets : (['normal'] as const)).map((type) => emptySet(type)),
    })),
    editing: null,
  };
}

/** The shape of a finished workout, kept as a plan: what was done, minus the numbers. */
export function routineFromWorkout(id: string, doc: WorkoutDoc, now: Date): Routine {
  return {
    id,
    name: doc.title,
    exercises: doc.exercises.map((e) => ({
      name: e.name,
      notes: '',
      sets: e.sets.map((s) => s.type),
      ...(e.mode ? { mode: e.mode } : {}),
      ...(e.linkNext ? { linkNext: true } : {}),
    })),
    updatedAt: now.toISOString(),
  };
}

export function reopen(doc: WorkoutDoc): ActiveWorkout {
  return {
    id: doc.id,
    title: doc.title,
    startedAt: doc.startedAt,
    notes: doc.notes,
    exercises: doc.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s })) })),
    editing: { endedAt: doc.endedAt, source: doc.source },
  };
}

function mapExercise(a: ActiveWorkout, index: number, fn: (e: LoggedExercise) => LoggedExercise): ActiveWorkout {
  return { ...a, exercises: a.exercises.map((e, i) => (i === index ? fn(e) : e)) };
}

/**
 * A new exercise opens with one empty set per set done last time (at least
 * one), so repeating a session is ticking rows rather than building them.
 */
export function addExercise(
  a: ActiveWorkout,
  name: string,
  previous: readonly LoggedSet[] = [],
  mode: ExerciseMode = 'reps',
): ActiveWorkout {
  const sets = previous.length > 0 ? previous.map((p) => emptySet(p.type)) : [emptySet()];
  return { ...a, exercises: [...a.exercises, { name, notes: '', sets, ...(mode === 'reps' ? {} : { mode }) }] };
}

export function setMode(a: ActiveWorkout, index: number, mode: ExerciseMode): ActiveWorkout {
  return mapExercise(a, index, (e) => ({ ...e, mode }));
}

/** Link or unlink an exercise with the one after it. */
export function toggleSuperset(a: ActiveWorkout, index: number): ActiveWorkout {
  if (index >= a.exercises.length - 1) return a;
  return mapExercise(a, index, (e) => ({ ...e, linkNext: !e.linkNext }));
}

/**
 * Warm-up sets placed ahead of an exercise's first working set. Existing
 * warm-ups that nobody has ticked are replaced, so pressing the button twice
 * does not stack them.
 */
export function insertWarmups(a: ActiveWorkout, index: number, warmups: ReadonlyArray<{ weightKg: number; reps: number }>): ActiveWorkout {
  return mapExercise(a, index, (e) => ({
    ...e,
    sets: [
      ...e.sets.filter((s) => s.type === 'warmup' && s.done),
      ...warmups.map((w) => ({ ...emptySet('warmup'), weightKg: w.weightKg, reps: w.reps })),
      ...e.sets.filter((s) => s.type !== 'warmup'),
    ],
  }));
}

export function removeExercise(a: ActiveWorkout, index: number): ActiveWorkout {
  return { ...a, exercises: keepLinked(a.exercises, a.exercises.map((_, i) => i !== index)) };
}

export function moveExercise(a: ActiveWorkout, index: number, by: -1 | 1): ActiveWorkout {
  const to = index + by;
  if (to < 0 || to >= a.exercises.length) return a;
  const next = [...a.exercises];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item as LoggedExercise);
  return { ...a, exercises: next };
}

export function setExerciseNotes(a: ActiveWorkout, index: number, notes: string): ActiveWorkout {
  return mapExercise(a, index, (e) => ({ ...e, notes }));
}

/** A new set starts from the one above it: same load and reps, not yet done. */
export function addSet(a: ActiveWorkout, index: number): ActiveWorkout {
  return mapExercise(a, index, (e) => {
    const last = e.sets[e.sets.length - 1];
    const next: LoggedSet = last
      ? { ...last, type: last.type === 'warmup' ? 'warmup' : 'normal', rpe: null, done: false }
      : emptySet();
    return { ...e, sets: [...e.sets, next] };
  });
}

export function updateSet(a: ActiveWorkout, index: number, setIndex: number, patch: Partial<LoggedSet>): ActiveWorkout {
  return mapExercise(a, index, (e) => ({
    ...e,
    sets: e.sets.map((s, i) => (i === setIndex ? { ...s, ...patch } : s)),
  }));
}

export function removeSet(a: ActiveWorkout, index: number, setIndex: number): ActiveWorkout {
  return mapExercise(a, index, (e) => ({ ...e, sets: e.sets.filter((_, i) => i !== setIndex) }));
}

/** Tapping the set number steps through normal, warm-up, drop set, to failure. */
export function cycleType(a: ActiveWorkout, index: number, setIndex: number): ActiveWorkout {
  const current = a.exercises[index]?.sets[setIndex]?.type ?? 'normal';
  const next = SET_TYPES[(SET_TYPES.indexOf(current) + 1) % SET_TYPES.length] as LoggedSet['type'];
  return updateSet(a, index, setIndex, { type: next });
}

/**
 * Ticking a set accepts the greyed suggestion in every box left empty, which is
 * what showing it there promises. What was typed is never overwritten.
 */
export function toggleDone(
  a: ActiveWorkout,
  index: number,
  setIndex: number,
  suggested?: Pick<LoggedSet, 'weightKg' | 'reps' | 'seconds' | 'distanceKm'>,
): ActiveWorkout {
  const e = a.exercises[index];
  const s = e?.sets[setIndex];
  if (!e || !s) return a;
  if (s.done) return updateSet(a, index, setIndex, { done: false });
  const mode = e.mode ?? 'reps';
  // Only the boxes this exercise shows: a value filled into a hidden one could not be seen or cleared.
  return updateSet(a, index, setIndex, {
    done: true,
    ...(suggested
      ? {
          weightKg: s.weightKg ?? (mode === 'distance' ? null : suggested.weightKg),
          reps: s.reps ?? (mode === 'reps' ? suggested.reps : null),
          seconds: s.seconds ?? (mode === 'reps' ? null : suggested.seconds),
          distanceKm: s.distanceKm ?? (mode === 'distance' ? (suggested.distanceKm ?? null) : null),
        }
      : {}),
  });
}

/**
 * The set to go to after one is ticked: the next open set of the exercise, or
 * in a superset the next exercise of the round. Null when there is none left.
 */
export function nextOpenSet(a: ActiveWorkout, index: number, setIndex: number): { exercise: number; set: number } | null {
  const groups = supersetGroups(a.exercises);
  const group = groups[index] ?? null;
  const open = (i: number, from = 0) => a.exercises[i]?.sets.findIndex((s, j) => j >= from && !s.done) ?? -1;
  if (group !== null) {
    const members = groups.flatMap((g, i) => (g === group ? [i] : []));
    const at = members.indexOf(index);
    for (const i of [...members.slice(at + 1), ...members.slice(0, at)]) {
      const set = open(i);
      if (set >= 0) return { exercise: i, set };
    }
  }
  const set = open(index, setIndex + 1);
  return set >= 0 ? { exercise: index, set } : null;
}

/**
 * The exercises marked to keep, with supersets intact: two survivors stay
 * linked only if they were in the same superset before. Without this, dropping
 * the last exercise of a superset would link the one before it to whatever
 * came next.
 */
export function keepLinked(exercises: readonly LoggedExercise[], keep: readonly boolean[]): LoggedExercise[] {
  const groups = supersetGroups(exercises);
  const kept = exercises.map((e, i) => ({ e, group: groups[i] ?? null })).filter((_, i) => keep[i]);
  return kept.map(({ e, group }, k) => {
    const { linkNext: _old, ...rest } = e;
    return group !== null && kept[k + 1]?.group === group ? { ...rest, linkNext: true } : rest;
  });
}

/**
 * Last time's sets lined up with this session's: the nth warm-up beside the
 * nth warm-up, the nth working set beside the nth working set. Position alone
 * would put a working set's numbers beside a warm-up as soon as the two
 * sessions warm up differently.
 */
export function alignPrevious(sets: readonly LoggedSet[], previous: readonly LoggedSet[]): Array<LoggedSet | undefined> {
  const warm = previous.filter((p) => p.type === 'warmup');
  const work = previous.filter((p) => p.type !== 'warmup');
  let w = 0;
  let k = 0;
  return sets.map((s) => (s.type === 'warmup' ? warm[w++] : work[k++]));
}

/** What "Finish" would do: the document to save, and how many unticked sets it drops. */
export function finish(a: ActiveWorkout, now: Date): { doc: WorkoutDoc; dropped: number; kept: number } {
  let dropped = 0;
  let kept = 0;
  const keep: boolean[] = [];
  const trimmed = a.exercises.map((e) => {
    // A ticked set with nothing in it records nothing: it goes the way of an unticked one.
    const sets = e.sets.filter((s) => s.done && (s.reps !== null || s.seconds !== null || (s.distanceKm ?? null) !== null));
    dropped += e.sets.length - sets.length;
    kept += sets.length;
    keep.push(sets.length > 0);
    return { ...e, notes: e.notes.trim(), sets };
  });
  const exercises = keepLinked(trimmed, keep);
  const stamp = now.toISOString();
  return {
    dropped,
    kept,
    doc: {
      id: a.id,
      title: a.title.trim() || defaultTitle(new Date(a.startedAt)),
      startedAt: a.startedAt,
      endedAt: a.editing ? a.editing.endedAt : stamp,
      notes: a.notes.trim(),
      exercises,
      source: a.editing?.source ?? 'logged',
      updatedAt: stamp,
    },
  };
}

const KEY = 'stronglog:active:';

export function loadActive(userId: string): ActiveWorkout | null {
  try {
    const raw = localStorage.getItem(KEY + userId);
    return raw ? (JSON.parse(raw) as ActiveWorkout) : null;
  } catch {
    return null;
  }
}

export function storeActive(userId: string, active: ActiveWorkout | null): void {
  try {
    if (active) localStorage.setItem(KEY + userId, JSON.stringify(active));
    else localStorage.removeItem(KEY + userId);
  } catch {
    /* storage full or blocked: the session still lives in memory */
  }
}
