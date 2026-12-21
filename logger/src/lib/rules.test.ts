import { describe, expect, it } from 'vitest';
import { parseWorkoutCsv } from '../../../src/ingest/sources';
import { emptySet, supersetGroups, type LoggedSet, type WorkoutDoc } from '../model';
import { addExercise, alignPrevious, finish, insertWarmups, removeExercise, startWorkout, toggleSuperset, updateSet } from './active';
import { workoutsToCsv } from './export';
import { exerciseSessions, modeFor, setsBefore } from './library';
import { platesPerSide, warmupSets } from './plates';
import { e1rm, liveRecords } from './records';
import { distanceText, fromDistance, parseDuration, toDistance } from './units';

const set = (weightKg: number | null, reps: number | null, extra: Partial<LoggedSet> = {}): LoggedSet => ({
  ...emptySet(), weightKg, reps, done: true, ...extra,
});

describe('live records', () => {
  const history = [set(60, 5, { type: 'warmup' }), set(100, 5), set(100, 4), set(90, 8)];

  it('sets none in an exercise\'s first ever session', () => {
    expect(liveRecords([], [set(100, 5), set(110, 5)], 'reps')).toEqual([[], []]);
  });

  it('calls a heavier load, a better estimated 1RM and more reps at a known load', () => {
    const out = liveRecords(history, [set(100, 6), set(102.5, 3), set(90, 8), set(100, 6)], 'reps');
    expect(out[0]).toEqual(['e1rm', 'reps']);       // 100x6 beats 100x5 on both
    expect(out[1]).toEqual(['load']);               // heavier, but a lower estimate, and a new load has no reps record
    expect(out[2]).toEqual([]);                     // equal to before is not a record
    expect(out[3]).toEqual([]);                     // already done earlier this session
  });

  it('ignores warm-ups and sets not yet ticked', () => {
    expect(liveRecords(history, [set(200, 5, { type: 'warmup' }), set(200, 5, { done: false })], 'reps')).toEqual([[], []]);
    // A warm-up in history is not what a working set has to beat.
    expect(liveRecords([set(120, 5, { type: 'warmup' }), set(100, 5)], [set(105, 5)], 'reps')[0]).toContain('load');
  });

  it('judges bodyweight sets on reps, and timed or distance work on their own measure', () => {
    expect(liveRecords([set(null, 8)], [set(null, 9), set(null, 9)], 'reps')).toEqual([['reps'], []]);
    expect(liveRecords([set(null, null, { seconds: 60 })], [set(null, null, { seconds: 75 })], 'time')).toEqual([['time']]);
    expect(liveRecords([set(null, null, { distanceKm: 5 })], [set(null, null, { distanceKm: 5 })], 'distance')).toEqual([[]]);
    expect(liveRecords([set(null, null, { distanceKm: 5 })], [set(null, null, { distanceKm: 5.2 })], 'distance')).toEqual([['distance']]);
  });

  it('estimates a 1RM only where the formula means something', () => {
    expect(e1rm(100, 1)).toBe(100);
    expect(e1rm(100, 5)).toBeCloseTo(116.67, 2);
    expect(e1rm(100, 13)).toBeNull();
    expect(e1rm(null, 5)).toBeNull();
  });
});

describe('plates and warm-ups', () => {
  it('loads a bar from the heaviest plate down', () => {
    expect(platesPerSide(100, 20, 'kg')).toEqual({ perSide: [25, 15], remainder: 0 });
    expect(platesPerSide(62.5, 20, 'kg')).toEqual({ perSide: [20, 1.25], remainder: 0 });
    expect(platesPerSide(225, 45, 'lb')).toEqual({ perSide: [45, 45], remainder: 0 });
    expect(platesPerSide(20, 20, 'kg')).toEqual({ perSide: [], remainder: 0 });
  });

  it('says what it cannot load instead of rounding silently', () => {
    expect(platesPerSide(61, 20, 'kg')).toEqual({ perSide: [20], remainder: 1 });
    expect(platesPerSide(15, 20, 'kg')).toBeNull();
  });

  it('ramps to a working weight, and shortens the ramp for a light one', () => {
    expect(warmupSets(100, 20, 'kg')).toEqual([
      { weight: 20, reps: 10 }, { weight: 40, reps: 5 }, { weight: 60, reps: 3 }, { weight: 80, reps: 2 },
    ]);
    expect(warmupSets(30, 20, 'kg')).toEqual([{ weight: 20, reps: 10 }, { weight: 25, reps: 2 }]);
    expect(warmupSets(20, 20, 'kg')).toEqual([]);
    // No bar: a dumbbell or machine lift ramps by percentage alone.
    expect(warmupSets(40, 0, 'kg')).toEqual([{ weight: 15, reps: 5 }, { weight: 25, reps: 3 }, { weight: 32.5, reps: 2 }]);
  });

  it('puts warm-ups ahead of the working sets and replaces unticked ones on a second press', () => {
    let a = addExercise(startWorkout('w', new Date(2026, 0, 5)), 'Squat');
    a = insertWarmups(a, 0, [{ weightKg: 20, reps: 10 }, { weightKg: 40, reps: 5 }]);
    a = insertWarmups(a, 0, [{ weightKg: 20, reps: 10 }]);
    expect(a.exercises[0]?.sets.map((s) => [s.type, s.weightKg])).toEqual([['warmup', 20], ['normal', null]]);
  });
});

describe('supersets, modes and durations', () => {
  it('groups exercises linked to the one after them', () => {
    expect(supersetGroups([{}, {}, {}])).toEqual([null, null, null]);
    expect(supersetGroups([{ linkNext: true }, {}, {}])).toEqual([0, 0, null]);
    expect(supersetGroups([{ linkNext: true }, { linkNext: true }, {}, { linkNext: true }, {}])).toEqual([0, 0, 0, 1, 1]);
    // A link on the last exercise points at nothing.
    expect(supersetGroups([{}, { linkNext: true }])).toEqual([null, null]);
  });

  it('links and unlinks, and never links the last exercise', () => {
    let a = addExercise(addExercise(startWorkout('w', new Date(2026, 0, 5)), 'A'), 'B');
    a = toggleSuperset(a, 0);
    expect(supersetGroups(a.exercises)).toEqual([0, 0]);
    expect(toggleSuperset(a, 1)).toBe(a);
    expect(supersetGroups(toggleSuperset(a, 0).exercises)).toEqual([null, null]);
  });

  it('keeps a superset honest when one of its exercises goes', () => {
    let a = startWorkout('w', new Date(2026, 0, 5));
    for (const n of ['A', 'B', 'C', 'D']) a = addExercise(a, n);
    a = toggleSuperset(toggleSuperset(a, 0), 1); // A+B+C, then D alone
    // Removing the last of the three must not link B to D.
    expect(supersetGroups(removeExercise(a, 2).exercises)).toEqual([0, 0, null]);
    // Removing the middle one leaves A and C together.
    expect(supersetGroups(removeExercise(a, 1).exercises)).toEqual([0, 0, null]);
    // Finishing with only A and D done leaves no superset at all.
    a = updateSet(updateSet(a, 0, 0, { reps: 5, done: true }), 3, 0, { reps: 5, done: true });
    const out = finish(a, new Date(2026, 0, 5, 1));
    expect(out.doc.exercises.map((e) => e.name)).toEqual(['A', 'D']);
    expect(supersetGroups(out.doc.exercises)).toEqual([null, null]);
  });

  it('leaves out a ticked set with nothing in it', () => {
    let a = addExercise(startWorkout('w', new Date(2026, 0, 5)), 'A');
    a = updateSet(a, 0, 0, { done: true });
    expect(finish(a, new Date())).toMatchObject({ kept: 0, dropped: 1 });
    a = updateSet(a, 0, 0, { seconds: 30 });
    expect(finish(a, new Date())).toMatchObject({ kept: 1, dropped: 0 });
  });

  it('lines last time up by kind of set, not by position', () => {
    const prev = [set(40, 8, { type: 'warmup' }), set(100, 5), set(100, 4)];
    const now = [set(20, 10, { type: 'warmup' }), set(40, 5, { type: 'warmup' }), set(60, 3, { type: 'warmup' }), set(null, null), set(null, null), set(null, null)];
    expect(alignPrevious(now, prev).map((p) => (p ? p.weightKg + 'x' + p.reps : null))).toEqual(['40x8', null, null, '100x5', '100x4', null]);
  });

  it('writes supersets, time and distance into the export, and StrongInsight reads them back', () => {
    const doc: WorkoutDoc = {
      id: 'w', title: 'Mixed', startedAt: '2026-01-05T17:00:00.000Z', endedAt: '2026-01-05T18:00:00.000Z', notes: '',
      exercises: [
        { name: 'Bench Press (Barbell)', notes: '', linkNext: true, sets: [set(80, 5)] },
        { name: 'Seated Row (Cable)', notes: '', sets: [set(60, 10)] },
        { name: 'Plank', notes: '', mode: 'time', sets: [set(null, null, { seconds: 90 })] },
        { name: 'Running', notes: '', mode: 'distance', sets: [set(null, null, { seconds: 1500, distanceKm: 5.2 })] },
      ],
      source: 'logged', updatedAt: '2026-01-05T18:00:00.000Z',
    };
    const csv = workoutsToCsv([doc]);
    const rows = csv.trim().split('\n').slice(1).map((r) => r.split(','));
    expect(rows.map((r) => r[5])).toEqual(['0', '0', '', '']);          // superset_id
    expect(rows[3]?.slice(11, 13)).toEqual(['5.2', '1500']);            // distance_km, duration_seconds
    const back = parseWorkoutCsv(csv, {});
    expect(back.sets.map((s) => [s.exerciseName, s.weightKg, s.reps, s.seconds, s.distanceRaw])).toEqual([
      ['Bench Press (Barbell)', 80, 5, null, null],
      ['Seated Row (Cable)', 60, 10, null, null],
      ['Plank', null, null, 90, null],
      ['Running', null, null, 1500, 5.2],
    ]);
  });

  it('measures a lift the way it was last logged, else by what its name suggests', () => {
    const w = (id: string, startedAt: string, exercises: WorkoutDoc['exercises']): WorkoutDoc => ({
      id, title: id, startedAt, endedAt: null, notes: '', exercises, source: 'logged', updatedAt: startedAt,
    });
    const history = [
      w('a', '2026-01-01T10:00:00.000Z', [{ name: 'Farmer Walk', notes: '', mode: 'distance', sets: [set(40, null, { distanceKm: 0.05 })] }]),
      w('b', '2026-01-03T10:00:00.000Z', [{ name: 'Squat (Barbell)', notes: '', sets: [set(100, 5), set(100, 5)] }]),
    ];
    expect(modeFor(history, 'farmer walk')).toBe('distance');
    expect(modeFor(history, 'Squat (Barbell)')).toBe('reps');
    expect(modeFor(history, 'Plank')).toBe('time');
    expect(modeFor(history, 'Something New')).toBe('reps');

    expect(setsBefore(history, 'Squat (Barbell)', '2026-01-03T10:00:00.000Z')).toEqual([]);
    expect(setsBefore(history, 'Squat (Barbell)', '2026-02-01T00:00:00.000Z')).toHaveLength(2);
    expect(exerciseSessions(history, 'Squat (Barbell)').map((s) => [s.workoutId, s.sets.length])).toEqual([['b', 2]]);
  });

  it('shows distance in miles beside pounds, and stores kilometres either way', () => {
    expect(distanceText(5, 'kg')).toBe('5 km');
    expect(distanceText(5, 'lb')).toBe('3.11 mi');
    expect(fromDistance(3, 'kg')).toBe(3);
    expect(fromDistance(3, 'lb')).toBeCloseTo(4.828, 3);
    // What was typed is what is shown back.
    for (const miles of [0.5, 1, 3.1, 13.11, 26.22]) expect(toDistance(fromDistance(miles, 'lb'), 'lb')).toBe(miles);
  });

  it('reads a duration typed as seconds or as a clock', () => {
    expect(parseDuration('90')).toBe(90);
    expect(parseDuration('1:30')).toBe(90);
    expect(parseDuration('1:02:03')).toBe(3723);
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('1:3x')).toBeNull();
  });
});
