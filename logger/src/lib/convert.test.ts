import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseWorkoutCsv } from '../../../src/ingest/sources';
import { volumeKg, workingSets } from '../model';
import { workoutsFromParse } from './convert';
import { workoutsToCsv } from './export';
import { importId } from './ids';
import { buildLibrary, previousSets, searchLibrary } from './library';

const SAMPLE = readFileSync(new URL('../../../fixtures/sample_workouts.csv', import.meta.url), 'utf8');
const now = new Date(2026, 0, 1);

describe('importing an export', () => {
  const parsed = parseWorkoutCsv(SAMPLE, { unit: 'kg' });

  it('brings every workout and every set across, already ticked', async () => {
    const docs = await workoutsFromParse(parsed, 'user-1', now);
    expect(docs).toHaveLength(parsed.workouts.length);
    const sets = docs.flatMap((d) => d.exercises.flatMap((e) => e.sets));
    expect(sets).toHaveLength(parsed.sets.length);
    expect(sets.every((s) => s.done)).toBe(true);
    expect(sets.filter((s) => s.type === 'warmup')).toHaveLength(parsed.sets.filter((s) => s.setKind === 'warmup').length);
    expect(docs.every((d) => d.source === 'import')).toBe(true);
    const first = docs[0]!;
    expect(first.startedAt).toBe(parsed.workouts[0]!.date.toISOString());
    expect(new Date(first.endedAt!).getTime() - new Date(first.startedAt).getTime()).toBe(parsed.workouts[0]!.durationSec * 1000);
    expect(workingSets(first)).toBeGreaterThan(0);
    expect(volumeKg(first)).toBeGreaterThan(0);
  });

  it('gives a workout the same id on every import, and a different one per user', async () => {
    const a = await workoutsFromParse(parsed, 'user-1', now);
    const b = await workoutsFromParse(parsed, 'user-1', new Date(2027, 0, 1));
    const c = await workoutsFromParse(parsed, 'user-2', now);
    expect(b.map((d) => d.id)).toEqual(a.map((d) => d.id));
    expect(new Set(a.map((d) => d.id)).size).toBe(a.length);
    expect(c[0]!.id).not.toBe(a[0]!.id);
    expect(await importId('u', 'w')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('builds the library from what was trained, with the catalogue underneath', async () => {
    const docs = await workoutsFromParse(parsed, 'user-1', now);
    const library = buildLibrary(docs, [{ name: 'Zercher Carry', equipment: 'barbell', primaryMuscle: 'abs' }]);
    const yours = library.filter((e) => e.origin === 'yours');
    expect(yours).toHaveLength(new Set(parsed.sets.map((s) => s.exerciseName)).size + 1);
    // Most used first, and nothing of yours is listed again from the catalogue.
    expect(yours[0]!.uses).toBeGreaterThanOrEqual(yours[1]!.uses);
    expect(library.length).toBeGreaterThan(700);
    expect(new Set(library.map((e) => e.name.toLowerCase())).size).toBe(library.length);
    expect(library.find((e) => e.name === 'Zercher Carry')).toMatchObject({ equipment: 'barbell', uses: 0 });
    // Saved with nothing chosen (typed in mid-workout): the name still gets its say...
    const loose = buildLibrary([], [{ name: 'Flutter Kicks', equipment: 'unknown', primaryMuscle: 'unknown' }]);
    expect(loose.find((e) => e.name === 'Flutter Kicks')?.primaryMuscle).toBe('abs');
    // ...and a choice the user did make beats the name.
    const chosen = buildLibrary([], [{ name: 'Flutter Kicks', equipment: 'unknown', primaryMuscle: 'quads' }, { name: 'VTUC', equipment: 'unknown', primaryMuscle: 'abs' }]);
    expect(chosen.find((e) => e.name === 'Flutter Kicks')?.primaryMuscle).toBe('quads');
    expect(chosen.find((e) => e.name === 'VTUC')?.primaryMuscle).toBe('abs');

    expect(searchLibrary(library, 'barbell squat')[0]?.name).toBe('Squat (Barbell)');
    expect(searchLibrary(library, 'zzzz')).toEqual([]);
    expect(searchLibrary(library, '', 10)).toHaveLength(10);
  });

  it('finds the previous session of a lift, never the current or a later one', async () => {
    const docs = await workoutsFromParse(parsed, 'user-1', now);
    const withSquat = docs.filter((d) => d.exercises.some((e) => e.name === 'Squat (Barbell)'));
    const [first, second] = [withSquat[0]!, withSquat[1]!];
    expect(previousSets(docs, 'Squat (Barbell)', first.startedAt)).toEqual([]);
    const prev = previousSets(docs, 'squat (barbell)', second.startedAt, second.id);
    expect(prev).toEqual(first.exercises.filter((e) => e.name === 'Squat (Barbell)').flatMap((e) => e.sets));
  });

  it('hands the history back out as a CSV StrongInsight reads to the same sets', async () => {
    const docs = await workoutsFromParse(parsed, 'user-1', now);
    const back = parseWorkoutCsv(workoutsToCsv(docs), { filename: 'stronglog.csv' });
    expect(back.report.source).toBe('hevy');
    expect(back.workouts).toHaveLength(parsed.workouts.length);
    expect(back.sets).toHaveLength(parsed.sets.length);
    // Strong's 0 in a column a set does not use comes back blank. StrongInsight
    // reads the two alike (its rules all test `reps === null || reps <= 0`).
    const key = (s: (typeof parsed.sets)[number]) =>
      [s.date.getTime(), s.exerciseName, s.setKind, s.reps ? s.weightKg : s.weightKg || null, s.reps || null, s.seconds || null, s.rpe].join('|');
    expect(back.sets.map(key).sort()).toEqual(parsed.sets.map(key).sort());
    expect(back.workouts.map((w) => [w.date.getTime(), w.durationSec])).toEqual(
      parsed.workouts.map((w) => [w.date.getTime(), w.durationSec]),
    );

    // A plank arrives as a timed exercise, not as zero reps at zero kilos.
    const plank = docs.flatMap((d) => d.exercises).find((e) => e.name === 'Plank');
    expect(plank?.mode).toBe('time');
    expect(plank?.sets[0]).toMatchObject({ weightKg: null, reps: null, distanceKm: null });
    expect(plank?.sets[0]?.seconds).toBeGreaterThan(0);

    // The two things an imported Strong file cannot exercise: awkward notes and a set to failure.
    const one = structuredClone(docs[0]!);
    one.exercises[0]!.notes = 'felt "heavy",\nsecond line';
    one.exercises[0]!.sets[0]!.type = 'failure';
    const odd = parseWorkoutCsv(workoutsToCsv([one]), {});
    expect(odd.report.failureSets).toBe(1);
    expect(odd.sets.find((s) => s.notes.includes('heavy'))?.notes).toBe('felt "heavy",\nsecond line');
  });
});
