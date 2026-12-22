import { describe, expect, it } from 'vitest';
import { parseWorkoutCsv } from '../../../src/ingest/sources';
import { guessMeta } from '../../../src/meta/guessMeta';
import { supersetGroups } from '../model';
import { demoData } from './demo';
import { workoutsToCsv } from './export';
import { liveRecords } from './records';
import { setsBefore } from './library';

const now = new Date(2026, 11, 22, 10, 0, 0);

describe('the demo account', () => {
  const data = demoData(now);

  it('is the same every time for a given day', () => {
    expect(demoData(now)).toEqual(data);
  });

  it('is eight weeks of three sessions, the newest one yesterday and none in the future', () => {
    expect(data.workouts).toHaveLength(24);
    const starts = data.workouts.map((w) => new Date(w.startedAt).getTime());
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    const last = new Date(data.workouts[23]!.startedAt);
    expect([last.getFullYear(), last.getMonth(), last.getDate()]).toEqual([2026, 11, 21]);
    for (const w of data.workouts) expect(new Date(w.endedAt!).getTime()).toBeLessThan(now.getTime());
  });

  it('shows off what the logger can do: a superset, a timed lift, warm-ups, routines in a folder', () => {
    const legs = data.workouts.find((w) => w.title === 'Legs')!;
    expect(supersetGroups(legs.exercises).filter((g) => g !== null)).toHaveLength(2);
    const all = data.workouts.flatMap((w) => w.exercises);
    expect(all.some((e) => e.mode === 'time' && e.sets.every((s) => (s.seconds ?? 0) > 0))).toBe(true);
    expect(all.some((e) => e.sets.some((s) => s.type === 'warmup'))).toBe(true);
    expect(data.routines.map((r) => [r.name, r.folder])).toEqual([
      ['Push', 'Push pull legs'], ['Pull', 'Push pull legs'], ['Legs', 'Push pull legs'],
    ]);
    expect(data.bodyweight.length).toBeGreaterThanOrEqual(8);
  });

  it('uses exercise names StrongInsight can place on a muscle', () => {
    const names = [...new Set(data.workouts.flatMap((w) => w.exercises.map((e) => e.name)))];
    expect(names.length).toBeGreaterThanOrEqual(15);
    for (const name of names) expect(guessMeta(name).primaryMuscle, name).not.toBe('unknown');
  });

  it('leaves a record within reach, so the first demo workout can earn a badge', () => {
    const squat = setsBefore(data.workouts, 'Squat (Barbell)', now.toISOString());
    const best = Math.max(...squat.filter((s) => s.type !== 'warmup').map((s) => s.weightKg ?? 0));
    const tried = liveRecords(squat, [{ type: 'normal', weightKg: best + 2.5, reps: 5, rpe: null, seconds: null, done: true }], 'reps');
    expect(tried[0]).toContain('load');
  });

  it('reaches StrongInsight whole', () => {
    const back = parseWorkoutCsv(workoutsToCsv(data.workouts), { filename: 'demo.csv' });
    expect(back.workouts).toHaveLength(24);
    expect(back.sets).toHaveLength(data.workouts.reduce((n, w) => n + w.exercises.reduce((m, e) => m + e.sets.length, 0), 0));
  });
});
