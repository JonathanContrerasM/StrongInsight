import { SET_TYPES, emptySet, type LoggedExercise, type LoggedSet, type Routine, type WorkoutDoc } from '../model';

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
    exercises: doc.exercises.map((e) => ({ name: e.name, notes: '', sets: e.sets.map((s) => s.type) })),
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
export function addExercise(a: ActiveWorkout, name: string, previous: readonly LoggedSet[] = []): ActiveWorkout {
  const sets = previous.length > 0 ? previous.map((p) => emptySet(p.type)) : [emptySet()];
  return { ...a, exercises: [...a.exercises, { name, notes: '', sets }] };
}

export function removeExercise(a: ActiveWorkout, index: number): ActiveWorkout {
  return { ...a, exercises: a.exercises.filter((_, i) => i !== index) };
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
 * Ticking a set that was left blank fills it from the previous session, which
 * is what the greyed "previous" value beside it promises.
 */
export function toggleDone(a: ActiveWorkout, index: number, setIndex: number, previous?: LoggedSet): ActiveWorkout {
  const s = a.exercises[index]?.sets[setIndex];
  if (!s) return a;
  if (s.done) return updateSet(a, index, setIndex, { done: false });
  const blank = s.weightKg === null && s.reps === null && s.seconds === null;
  return updateSet(a, index, setIndex, {
    done: true,
    ...(blank && previous ? { weightKg: previous.weightKg, reps: previous.reps, seconds: previous.seconds } : {}),
  });
}

/** What "Finish" would do: the document to save, and how many unticked sets it drops. */
export function finish(a: ActiveWorkout, now: Date): { doc: WorkoutDoc; dropped: number; kept: number } {
  let dropped = 0;
  let kept = 0;
  const exercises: LoggedExercise[] = [];
  for (const e of a.exercises) {
    const sets = e.sets.filter((s) => s.done);
    dropped += e.sets.length - sets.length;
    kept += sets.length;
    if (sets.length > 0) exercises.push({ ...e, notes: e.notes.trim(), sets });
  }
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
