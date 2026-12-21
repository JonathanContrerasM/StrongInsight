import { describe, expect, it } from 'vitest';
import { emptySet, type LoggedSet, type WorkoutDoc } from '../model';
import {
  addExercise, addSet, cycleType, defaultTitle, finish, moveExercise, removeSet, reopen, startWorkout, toggleDone, updateSet,
} from './active';

const at = new Date(2026, 0, 5, 18, 30);
const done = (weightKg: number | null, reps: number, type: LoggedSet['type'] = 'normal'): LoggedSet => ({
  ...emptySet(type), weightKg, reps, done: true,
});

describe('the workout in progress', () => {
  it('names a session after the time of day, as Strong does', () => {
    expect(defaultTitle(new Date(2026, 0, 5, 7))).toBe('Morning Workout');
    expect(defaultTitle(at)).toBe('Evening Workout');
    expect(defaultTitle(new Date(2026, 0, 5, 23))).toBe('Night Workout');
  });

  it('opens a repeated exercise with last time\'s set structure, empty', () => {
    const a = addExercise(startWorkout('w', at), 'Squat (Barbell)', [done(60, 5, 'warmup'), done(100, 5), done(100, 5)]);
    expect(a.exercises[0]?.sets.map((s) => [s.type, s.weightKg, s.done])).toEqual([
      ['warmup', null, false], ['normal', null, false], ['normal', null, false],
    ]);
    expect(addExercise(startWorkout('w', at), 'New Lift').exercises[0]?.sets).toHaveLength(1);
  });

  it('starts a new set from the one above it', () => {
    let a = addExercise(startWorkout('w', at), 'Bench');
    a = updateSet(a, 0, 0, { weightKg: 80, reps: 5, rpe: 9, done: true, type: 'failure' });
    a = addSet(a, 0);
    expect(a.exercises[0]?.sets[1]).toEqual({ type: 'normal', weightKg: 80, reps: 5, rpe: null, seconds: null, done: false });
  });

  it('cycles the set type and fills a blank set from last time when ticked', () => {
    let a = addExercise(startWorkout('w', at), 'Bench');
    a = cycleType(a, 0, 0);
    expect(a.exercises[0]?.sets[0]?.type).toBe('warmup');
    a = cycleType(cycleType(cycleType(a, 0, 0), 0, 0), 0, 0);
    expect(a.exercises[0]?.sets[0]?.type).toBe('normal');

    a = toggleDone(a, 0, 0, done(82.5, 6));
    expect(a.exercises[0]?.sets[0]).toMatchObject({ weightKg: 82.5, reps: 6, done: true });
    // A set the user typed into is never overwritten by the previous value.
    let b = updateSet(addExercise(startWorkout('w', at), 'Bench'), 0, 0, { reps: 3 });
    b = toggleDone(b, 0, 0, done(82.5, 6));
    expect(b.exercises[0]?.sets[0]).toMatchObject({ weightKg: null, reps: 3, done: true });
    expect(toggleDone(b, 0, 0).exercises[0]?.sets[0]?.done).toBe(false);
  });

  it('reorders exercises and removes sets', () => {
    let a = addExercise(addExercise(startWorkout('w', at), 'A'), 'B');
    a = moveExercise(a, 1, -1);
    expect(a.exercises.map((e) => e.name)).toEqual(['B', 'A']);
    expect(moveExercise(a, 0, -1)).toBe(a);
    expect(removeSet(a, 0, 0).exercises[0]?.sets).toHaveLength(0);
  });

  it('keeps only ticked sets on finish, and drops exercises left with none', () => {
    let a = addExercise(addExercise(startWorkout('w', at), 'Bench'), 'Curl');
    a = { ...a, title: '  ' };
    a = updateSet(a, 0, 0, { weightKg: 80, reps: 5, done: true });
    a = addSet(a, 0);
    const end = new Date(2026, 0, 5, 19, 30);
    const { doc, dropped, kept } = finish(a, end);
    expect([kept, dropped]).toEqual([1, 2]);
    expect(doc.exercises.map((e) => [e.name, e.sets.length])).toEqual([['Bench', 1]]);
    expect(doc).toMatchObject({ id: 'w', title: 'Evening Workout', source: 'logged', endedAt: end.toISOString() });
  });

  it('keeps the original end time and origin when an old workout is edited', () => {
    const saved: WorkoutDoc = {
      id: 'x', title: 'Legs', startedAt: at.toISOString(), endedAt: new Date(2026, 0, 5, 19, 40).toISOString(),
      notes: '', exercises: [{ name: 'Squat', notes: '', sets: [done(100, 5)] }], source: 'import', updatedAt: at.toISOString(),
    };
    const a = updateSet(reopen(saved), 0, 0, { reps: 6 });
    const { doc } = finish(a, new Date(2026, 5, 1));
    expect(doc).toMatchObject({ id: 'x', endedAt: saved.endedAt, source: 'import' });
    expect(doc.exercises[0]?.sets[0]?.reps).toBe(6);
    expect(saved.exercises[0]?.sets[0]?.reps).toBe(5); // the stored copy was not mutated
  });
});
