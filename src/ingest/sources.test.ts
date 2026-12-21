import { describe, expect, it } from 'vitest';
import { parseLooseDate, sniffDateOrder } from './dates';
import { parseHevyCsv } from './parseHevyCsv';
import { NeedsMappingError, guessMapping, parseGenericCsv, peekCsv } from './parseGenericCsv';
import { detectSource, mergeParses, nameKey, parseWorkoutCsv } from './sources';

const ymdhm = (d: Date | null) =>
  d === null
    ? null
    : [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()].join('-');

describe('parseLooseDate', () => {
  it.each([
    // Hevy's website export: US English, 12-hour clock.
    ['Oct 28, 2026, 6:04 PM', '2026-10-28-18-4'],
    ['Oct 13, 2026, 12:05 AM', '2026-10-13-0-5'],
    ['Oct 13, 2026, 12:05 PM', '2026-10-13-12-5'],
    // Hevy's app export: the phone's language, day first, 24-hour clock.
    ['28 Oct 2026, 18:04', '2026-10-28-18-4'],
    ['13 Okt. 2026, 18:04', '2026-10-13-18-4'],
    ['26 janv. 2024, 07:30', '2024-1-26-7-30'],
    ['3 mars 2025, 09:00', '2025-3-3-9-0'],
    ['5 März 2025, 09:00', '2025-3-5-9-0'],
    ['14 dic 2025, 20:15', '2025-12-14-20-15'],
    ['1 août 2025, 08:00', '2025-8-1-8-0'],
    // Year-first shapes.
    ['2023-01-09 18:15:00', '2023-1-9-18-15'],
    ['2026/10/24', '2026-10-24-0-0'],
    ['2023-01-09T18:15', '2023-1-9-18-15'],
  ])('reads %s', (raw, expected) => {
    expect(ymdhm(parseLooseDate(raw))).toBe(expected);
  });

  it('honours an explicit UTC offset as an instant', () => {
    const d = parseLooseDate('2026-10-24 18:24:59 +0000');
    expect(d?.getTime()).toBe(Date.UTC(2026, 9, 24, 18, 24, 59));
  });

  it('uses the order only where the numbers leave a choice', () => {
    expect(ymdhm(parseLooseDate('03/04/2025', 'dmy'))).toBe('2025-4-3-0-0');
    expect(ymdhm(parseLooseDate('03/04/2025', 'mdy'))).toBe('2025-3-4-0-0');
    // 28 cannot be a month, whatever the setting says.
    expect(ymdhm(parseLooseDate('10/28/2026', 'dmy'))).toBe('2026-10-28-0-0');
    expect(ymdhm(parseLooseDate('28.10.26 07:00', 'mdy'))).toBe('2026-10-28-7-0');
  });

  it('returns null rather than a rolled-over date', () => {
    expect(parseLooseDate('31 Feb 2025, 10:00')).toBeNull();
    expect(parseLooseDate('not a date')).toBeNull();
    expect(parseLooseDate('')).toBeNull();
  });

  it('sniffs the order from the first value that settles it', () => {
    expect(sniffDateOrder(['01/02/2025', '13/02/2025'])).toBe('dmy');
    expect(sniffDateOrder(['01/02/2025', '02/13/2025'])).toBe('mdy');
    expect(sniffDateOrder(['01/02/2025'])).toBeNull();
  });
});

const HEVY_HEADER =
  '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"';

/** Newest first, as Hevy writes it. */
const HEVY = [
  HEVY_HEADER,
  '"Push A","28 Oct 2026, 18:04","28 Oct 2026, 19:06","Slept badly","Bench Press (Barbell)",,"Pause the first rep\\nslow",0,"warmup",40,10,,,',
  '"Push A","28 Oct 2026, 18:04","28 Oct 2026, 19:06","Slept badly","Bench Press (Barbell)",,"Pause the first rep\\nslow",1,"normal",80,5,,,8.5',
  '"Push A","28 Oct 2026, 18:04","28 Oct 2026, 19:06","Slept badly","Bench Press (Barbell)",,"Pause the first rep\\nslow",2,"failure",80,3,,,10',
  '"Push A","28 Oct 2026, 18:04","28 Oct 2026, 19:06","Slept badly","Pull Up",1,"",0,"normal",,8,,,',
  '"Push A","28 Oct 2026, 18:04","28 Oct 2026, 19:06","Slept badly","Plank",1,"",0,"normal",,,,60,',
  '"Pull","Oct 13, 2026, 9:50 PM","Oct 13, 2026, 11:00 PM","","Bent Over Row (Barbell)",,"",0,"dropset",60,12,,,',
  '"Pull","Oct 13, 2026, 9:50 PM","Oct 13, 2026, 11:00 PM","","Bent Over Row (Barbell)",,"",1,"mystery",60,12,,,',
].join('\r\n');

describe('parseHevyCsv', () => {
  const { sets, workouts, report } = parseHevyCsv(HEVY, { filename: 'workouts.csv' });

  it('reads workouts with their title and a duration from start and end', () => {
    expect(workouts.map((w) => w.name)).toEqual(['Push A', 'Pull']);
    expect(workouts[0]?.durationSec).toBe(62 * 60);
    expect(workouts[1]?.durationSec).toBe(70 * 60);
  });

  it('maps set types, counting failure as a working set', () => {
    expect(sets.map((s) => s.setKind)).toEqual(['warmup', 'working', 'working', 'working', 'working', 'dropset']);
    expect(report.failureSets).toBe(1);
    expect(report.warmupSets).toBe(1);
    expect(report.dropSets).toBe(1);
  });

  it('never silently drops a set type it does not know', () => {
    expect(report.unknownTokens).toEqual([{ raw: 'mystery', line: 8, exerciseName: 'Bent Over Row (Barbell)' }]);
  });

  it('keeps a blank weight as missing and reads RPE and holds', () => {
    const pullUp = sets.find((s) => s.exerciseName === 'Pull Up');
    expect(pullUp?.weightKg).toBeNull();
    expect(pullUp?.reps).toBe(8);
    expect(sets[1]?.rpe).toBe(8.5);
    expect(sets.find((s) => s.exerciseName === 'Plank')?.seconds).toBe(60);
    expect(report.isometricSets).toBe(1);
  });

  it('numbers sets per exercise and turns the app\'s literal \\n into a line break', () => {
    expect(sets.slice(0, 3).map((s) => s.setOrder)).toEqual([1, 2, 3]);
    expect(sets[0]?.notes).toBe('Pause the first rep\nslow');
  });

  it('takes the unit from the header, not from the setting', () => {
    expect(report.unit).toBe('kg');
    expect(report.unitSource).toBe('header');
    const lbs = parseHevyCsv(HEVY.replace('"weight_kg"', '"weight_lbs"'), { unit: 'kg' });
    expect(lbs.report.unit).toBe('lb');
    expect(lbs.sets[1]?.weightKg).toBeCloseTo(80 * 0.45359237, 6);
  });
});

const STRONG = [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
  '2026-10-13 21:50:31,"Evening Workout",1h 10m,"Bent Over Row (Barbell)",1,60,12,0,0,,,',
  '2026-10-13 21:50:31,"Evening Workout",1h 10m,"Bent Over Row (Barbell)",2,60,12,0,0,,,',
  '2026-09-01 18:00:00,"Evening Workout",50m,"bench press (barbell)",1,75,5,0,0,,,',
].join('\n');

describe('detectSource and parseWorkoutCsv', () => {
  it('recognises each export by its header', () => {
    expect(detectSource(peekCsv(HEVY).headers)).toBe('hevy');
    expect(detectSource(peekCsv(STRONG).headers)).toBe('strong');
    expect(detectSource(['Date', 'Exercise', 'Weight', 'Reps'])).toBe('generic');
  });

  it('returns every source oldest-first', () => {
    const hevy = parseWorkoutCsv(HEVY);
    expect(hevy.workouts.map((w) => w.name)).toEqual(['Pull', 'Push A']);
    expect(hevy.sets[0]?.exerciseName).toBe('Bent Over Row (Barbell)');
    // Sets keep their order inside the workout.
    expect(hevy.sets.filter((s) => s.exerciseName === 'Bench Press (Barbell)').map((s) => s.setOrder)).toEqual([1, 2, 3]);
    expect(hevy.report.sources).toHaveLength(1);
    expect(hevy.report.sources[0]?.source).toBe('hevy');
  });

  it('asks for a mapping rather than guessing at an unknown file', () => {
    expect(() => parseWorkoutCsv('Date,Exercise,Weight,Reps\n2025-01-01,Squat,100,5')).toThrow(NeedsMappingError);
  });
});

describe('parseGenericCsv', () => {
  // FitNotes' shape: date only, a unit cell per row, one row per set.
  const FITNOTES = [
    'Date,Exercise,Category,Weight,Weight Unit,Reps,Distance,Distance Unit,Time,Comment',
    '2025-03-02,Flat Barbell Bench Press,Chest,100.0,kgs,5,,,,',
    '2025-03-02,Flat Barbell Bench Press,Chest,220.0,lbs,5,,,,"felt heavy"',
    '2025-03-01,Barbell Squat,Legs,120.0,kgs,3,,,,',
    '2025-03-01,,Legs,,,,,,,',
  ].join('\n');

  it('guesses a mapping from ordinary header names', () => {
    const m = guessMapping(peekCsv(FITNOTES));
    expect(m).toMatchObject({ date: 'Date', exercise: 'Exercise', weight: 'Weight', reps: 'Reps', unitColumn: 'Weight Unit', notes: 'Comment' });
  });

  it('groups rows into one workout a day, oldest first, converting per-row units', () => {
    const { workouts, sets, report } = parseGenericCsv(FITNOTES, guessMapping(peekCsv(FITNOTES)));
    expect(workouts).toHaveLength(2);
    expect(sets.map((s) => s.exerciseName)).toEqual(['Barbell Squat', 'Flat Barbell Bench Press', 'Flat Barbell Bench Press']);
    expect(sets[1]?.weightKg).toBe(100);
    expect(sets[2]?.weightKg).toBeCloseTo(99.79, 2);
    expect(sets[2]?.setOrder).toBe(2);
    expect(sets[2]?.notes).toBe('felt heavy');
    expect(report.rowsSkipped).toBe(1);
    expect(report.source).toBe('generic');
  });

  it('reads a warm-up marker and a unit from the weight header', () => {
    const csv = ['Day,Lift,Weight (lbs),Reps,Type', '03/14/2025,Deadlift,135,5,Warm-up', '03/14/2025,Deadlift,315,3,'].join('\n');
    const { sets, report } = parseGenericCsv(csv, {
      date: 'Day',
      exercise: 'Lift',
      weight: 'Weight (lbs)',
      reps: 'Reps',
      setType: 'Type',
      dateOrder: 'mdy',
    });
    expect(sets.map((s) => s.setKind)).toEqual(['warmup', 'working']);
    expect(report.unit).toBe('lb');
    expect(sets[1]?.weightKg).toBeCloseTo(142.88, 2);
    expect(sets[0]?.date.getMonth()).toBe(2);
  });

  it('refuses a mapping that names a column the file lacks', () => {
    expect(() => parseGenericCsv('a,b\n1,2', { date: 'Date', exercise: 'Exercise', dateOrder: 'dmy' })).toThrow(/does not have/);
  });
});

describe('mergeParses', () => {
  const strong = parseWorkoutCsv(STRONG, { filename: 'strong.csv' });
  const hevy = parseWorkoutCsv(HEVY, { filename: 'hevy.csv' });
  const merged = mergeParses([strong, hevy]);

  it('drops the session both files describe and keeps the rest', () => {
    // 13 Oct is in both (Hevy imported it from Strong, a few seconds apart).
    expect(merged.workouts).toHaveLength(3);
    expect(merged.report.sources.map((s) => [s.filename, s.workouts, s.duplicateWorkouts])).toEqual([
      ['strong.csv', 2, 0],
      ['hevy.csv', 1, 1],
    ]);
  });

  it('matches a duplicate by content when the start times disagree', () => {
    const shifted = parseWorkoutCsv(STRONG.replace(/2026-10-13 21:50:31/g, '2026-10-13 08:00:00'), { filename: 's.csv' });
    // Same day, same sets, different clock: still one session. (The Hevy copy
    // lost a row to the unknown set type, so compare against a matching file.)
    const twin = parseWorkoutCsv(STRONG.replace(/2026-10-13 21:50:31/g, '2026-10-13 20:00:00'), { filename: 't.csv' });
    expect(mergeParses([shifted, twin]).workouts).toHaveLength(2);
  });

  it('respells names that differ only by case and spacing, first file winning', () => {
    expect(nameKey('Bench Press (Barbell)')).toBe(nameKey('bench press  (barbell)'));
    const names = new Set(merged.sets.map((s) => s.exerciseName));
    expect(names.has('bench press (barbell)')).toBe(true);
    expect(names.has('Bench Press (Barbell)')).toBe(false);
    expect(merged.report.sources[1]?.renamedExercises).toBe(1);
  });

  it('keeps ids unique and the result in date order', () => {
    expect(new Set(merged.sets.map((s) => s.id)).size).toBe(merged.sets.length);
    expect(new Set(merged.workouts.map((w) => w.id)).size).toBe(merged.workouts.length);
    const times = merged.workouts.map((w) => w.date.getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    for (const s of merged.sets) expect(merged.workouts.some((w) => w.id === s.workoutId)).toBe(true);
    expect(merged.report.setsParsed).toBe(merged.sets.length);
  });

  it('returns a single file untouched', () => {
    expect(mergeParses([strong])).toBe(strong);
  });
});
