import { describe, expect, it } from 'vitest';
import { emptySet, type LoggedSet, type WorkoutDoc } from '../model';
import { addExercise, addSet, nextOpenSet, startWorkout, toggleDone, toggleSuperset } from './active';
import { compareSession } from './compare';
import { pressKey, stepValue } from './keypad';
import { buildLibrary } from './library';
import { suggestSets } from './suggest';
import { bestSet, summarize } from './summary';

const set = (weightKg: number | null, reps: number | null, more: Partial<LoggedSet> = {}): LoggedSet => ({
  ...emptySet(), weightKg, reps, done: true, ...more,
});
const doc = (id: string, startedAt: Date, sets: LoggedSet[], name = 'Bench Press (Barbell)'): WorkoutDoc => ({
  id, title: 'Push', startedAt: startedAt.toISOString(), endedAt: new Date(startedAt.getTime() + 3_600_000).toISOString(),
  notes: '', exercises: [{ name, notes: '', sets }], source: 'logged', updatedAt: startedAt.toISOString(),
});

describe('what an empty set offers', () => {
  const last = [set(75, 8), set(77.5, 7), set(77.5, 5)];

  it('is last time until something is entered, then the set above', () => {
    expect(suggestSets([emptySet(), emptySet()], last).map((s) => s?.weightKg)).toEqual([75, 77.5]);
    const after = suggestSets([set(80, 6), emptySet(), emptySet()], last);
    expect(after.slice(1).map((s) => [s?.weightKg, s?.reps])).toEqual([[80, 6], [80, 6]]);
  });

  it('completes a half-typed set from its own suggestion', () => {
    const s = suggestSets([{ ...emptySet(), weightKg: 80 }, emptySet()], last);
    expect([s[1]?.weightKg, s[1]?.reps]).toEqual([80, 8]);
  });

  it('never carries a warm-up into a working set, nor a working load into a drop set', () => {
    const prev = [set(40, 10, { type: 'warmup' }), set(75, 8), set(50, 12, { type: 'drop' })];
    const s = suggestSets([set(45, 10, { type: 'warmup' }), emptySet(), emptySet('drop')], prev);
    expect(s[1]?.weightKg).toBe(75);
    const t = suggestSets([set(45, 10, { type: 'warmup' }), set(80, 6), emptySet('drop')], prev);
    expect(t[2]?.weightKg).toBe(50);
  });

  it('does not invent a load for a bodyweight set that was ticked without one', () => {
    expect(suggestSets([set(null, 10), emptySet()], [set(10, 8), set(10, 8)])[1]?.weightKg).toBeNull();
  });
});

describe('comparing with earlier sessions', () => {
  const last = [set(20, 10, { type: 'warmup' }), set(80, 10), set(80, 10), set(80, 10)];
  const older = [set(60, 10), set(60, 10)];

  it('compares at the same number of sets, and leaves warm-ups out', () => {
    const c = compareSession([set(20, 10, { type: 'warmup' }), set(88, 10), emptySet()], [last, older], 'reps', 'last');
    expect(c).toMatchObject({ metric: 'volume', sets: 1, now: 880, samePoint: 800, full: 2400 });
    expect(c?.change).toBeCloseTo(0.1);
  });

  it('averages several sessions', () => {
    expect(compareSession([set(70, 10)], [last, older], 'reps', 'average')).toMatchObject({ samePoint: 700, full: 1800, sessions: 2 });
  });

  it('counts reps for bodyweight work, and says nothing without a history', () => {
    expect(compareSession([set(null, 12)], [[set(null, 10)]], 'reps', 'last')).toMatchObject({ metric: 'reps', now: 12, samePoint: 10 });
    expect(compareSession([set(80, 5)], [], 'reps', 'last')).toBeNull();
  });
});

describe('the number pad', () => {
  it('replaces on the first key, then appends', () => {
    expect(pressKey('80', '9', true)).toBe('9');
    expect(pressKey('9', '5', false)).toBe('95');
    expect(pressKey('95', '.', false)).toBe('95.');
    expect(pressKey('95.5', '.', false)).toBe('95.5');
    expect(pressKey('95', 'back', false)).toBe('9');
    expect(pressKey('95', 'back', true)).toBe('');
    expect(pressKey('1', ':', false)).toBe('1:');
  });

  it('steps from the suggestion when the box is empty', () => {
    expect(stepValue(null, 80, 'weight', 'kg', 1)).toBe(82.5);
    expect(stepValue(null, 80, 'weight', 'lb', -1)).toBe(75);
    expect(stepValue(0, null, 'reps', 'kg', -1)).toBe(0);
    expect(stepValue(10, null, 'rpe', 'kg', 1)).toBe(10);
  });
});

describe('where Next goes', () => {
  it('walks down an exercise and stops at its end', () => {
    let a = addSet(addExercise(startWorkout('w', new Date()), 'A'), 0);
    a = toggleDone(a, 0, 0, set(80, 5));
    expect(nextOpenSet(a, 0, 0)).toEqual({ exercise: 0, set: 1 });
    a = toggleDone(a, 0, 1);
    expect(nextOpenSet(a, 0, 1)).toBeNull();
  });

  it('alternates within a superset', () => {
    let a = addExercise(addExercise(startWorkout('w', new Date()), 'A'), 'B');
    a = toggleSuperset(addSet(addSet(a, 0), 1), 0);
    a = toggleDone(a, 0, 0);
    expect(nextOpenSet(a, 0, 0)).toEqual({ exercise: 1, set: 0 });
    a = toggleDone(a, 1, 0);
    expect(nextOpenSet(a, 1, 0)).toEqual({ exercise: 0, set: 1 });
  });
});

describe('the summary of a workout', () => {
  // Wednesday; the first is the Monday of the same week, the other the week before.
  const now = doc('c', new Date(2026, 0, 14, 18), [set(40, 10, { type: 'warmup' }), set(85, 5, { rpe: 9 }), set(80, 8, { rpe: 8 })]);
  const all = [doc('a', new Date(2026, 0, 7, 18), [set(75, 5)]), doc('b', new Date(2026, 0, 12, 18), [set(80, 5), set(80, 5)]), now];
  const s = summarize(now, all, buildLibrary(all, []));

  it('numbers the workout and adds it up', () => {
    expect(s).toMatchObject({ number: 3, ofWeek: 2, seconds: 3600, sets: 2, reps: 13, rpe: 8.5, volumeKg: 400 + 425 + 640 });
    expect(s.muscles).toEqual([{ muscle: 'chest', sets: 2 }]);
  });

  it('finds the best set, the records and the change since last time', () => {
    expect(s.exercises[0]?.best).toMatchObject({ weightKg: 80, reps: 8 });
    expect(s.exercises[0]?.records).toContain('load');
    expect(s.records).toBe(2);
    expect(s.exercises[0]?.versusLast?.change).toBeCloseTo(1065 / 800 - 1);
  });

  it('picks reps for bodyweight and seconds for time', () => {
    expect(bestSet([set(null, 8), set(null, 11)], 'reps')?.reps).toBe(11);
    expect(bestSet([set(null, null, { seconds: 60 }), set(null, null, { seconds: 90 })], 'time')?.seconds).toBe(90);
  });
});
