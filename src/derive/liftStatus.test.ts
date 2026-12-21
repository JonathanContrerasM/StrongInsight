import { describe, expect, it } from 'vitest';
import { parseCsv } from '../ingest/parseCsv';
import { guessMeta } from '../meta/guessMeta';
import { enrich, makeCsv, type RowSpec } from '../test/helpers';
import type { ExerciseMeta } from '../model/types';
import { liftStatuses, nextLoadKg, weeklySetsHistory, type LiftStatus } from './liftStatus';
import { fatigueStimuli } from './recovery';

/**
 * The status has to be right in both directions: a planted climb, stall and
 * slide must each be named, and a lift that merely jitters must NOT be -- a
 * version that called everything "stalled" would pass a positives-only suite.
 */

const iso = (d: Date) =>
  d.getFullYear() +
  '-' + String(d.getMonth() + 1).padStart(2, '0') +
  '-' + String(d.getDate()).padStart(2, '0') +
  ' 18:00:00';

/** One session a week for `weights.length` weeks, one top set each. */
function weekly(exercise: string, weights: number[], reps: number | number[] = 5, from = new Date(2024, 0, 1)): RowSpec[] {
  return weights.map((weight, i) => ({
    date: iso(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i * 7)),
    workout: 'W',
    exercise,
    weight,
    reps: Array.isArray(reps) ? (reps[i] as number) : reps,
  }));
}

function run(rows: RowSpec[], overrides: Record<string, Partial<ExerciseMeta>> = {}) {
  const { sets } = parseCsv(makeCsv(rows));
  const meta: Record<string, ExerciseMeta> = {};
  for (const n of new Set(sets.map((s) => s.exerciseName))) meta[n] = { ...guessMeta(n), ...overrides[n] };
  const lookup = (n: string) => meta[n];
  const enriched = enrich(sets, meta, [], 80);
  return { summary: liftStatuses(enriched, lookup), enriched, lookup };
}

const find = (lifts: LiftStatus[], name: string) => lifts.find((l) => l.name === name);

describe('liftStatuses', () => {
  const climb = [100, 101, 102.5, 102.5, 105, 106, 107.5, 107.5, 110, 111, 112.5, 115];
  const flat = [100, 100, 100.5, 100, 99.5, 100, 100, 100.5, 100, 100, 99.5, 100];
  const slide = [115, 112.5, 112.5, 110, 109, 107.5, 106, 105, 102.5, 102.5, 101, 100];
  const noisy = [100, 92, 104, 95, 101, 90, 103, 97, 99, 93, 105, 96];

  const { summary } = run([
    ...weekly('Squat (Barbell)', climb),
    ...weekly('Bench Press (Barbell)', flat),
    ...weekly('Overhead Press (Barbell)', slide),
    ...weekly('Deadlift (Barbell)', noisy),
  ]);

  it('names a climb, a stall and a slide', () => {
    expect(find(summary.lifts, 'Squat (Barbell)')?.state).toBe('progressing');
    expect(find(summary.lifts, 'Bench Press (Barbell)')?.state).toBe('stalled');
    expect(find(summary.lifts, 'Overhead Press (Barbell)')?.state).toBe('regressing');
  });

  it('refuses to call a lift that only jitters', () => {
    expect(find(summary.lifts, 'Deadlift (Barbell)')?.state).toBe('unclear');
    expect(find(summary.lifts, 'Deadlift (Barbell)')?.advice.kind).toBe('none');
  });

  it('orders what needs attention first and counts each state', () => {
    expect(summary.lifts.map((l) => l.state)).toEqual(['regressing', 'stalled', 'progressing', 'unclear']);
    expect(summary.counts).toEqual({ regressing: 1, stalled: 1, progressing: 1, unclear: 1, thin: 0 });
  });

  it('reports the fitted change over the window', () => {
    const squat = find(summary.lifts, 'Squat (Barbell)') as LiftStatus;
    expect(squat.sessions).toBe(12);
    expect(squat.spanDays).toBe(77);
    expect(squat.changeKg).toBeGreaterThan(12);
    expect(squat.changeFraction).toBeGreaterThan(0.1);
    expect(squat.perMonthKg).toBeGreaterThan(4);
  });

  it('tells a low-rep stall to add reps and a high-rep one to add load', () => {
    const bench = find(summary.lifts, 'Bench Press (Barbell)') as LiftStatus;
    expect(bench.advice).toEqual({ kind: 'add-reps', fromReps: 5, toReps: 7 });

    const highRep = run(weekly('Bicep Curl (Barbell)', flat.map((w) => w / 4), 10)).summary.lifts[0] as LiftStatus;
    expect(highRep.state).toBe('stalled');
    expect(highRep.advice).toEqual({ kind: 'add-load', reps: 10, backToReps: 7 });
  });

  it('answers a slide with frequency when the lift is being trained less', () => {
    // Weekly for two months, then twice in the last four weeks.
    const rows = weekly('Squat (Barbell)', [115, 114, 113, 112, 111, 110, 109, 108]);
    const late = (days: number, weight: number): RowSpec => ({
      date: iso(new Date(2024, 0, 1 + days)),
      workout: 'W',
      exercise: 'Squat (Barbell)',
      weight,
      reps: 5,
    });
    const status = run([...rows, late(63, 105), late(84, 101)]).summary.lifts[0] as LiftStatus;
    expect(status.state).toBe('regressing');
    expect(status.advice).toEqual({ kind: 'train-more', recentSessions: 2, priorSessions: 3 });
    // At an unchanged frequency the answer is to back off instead.
    expect((find(summary.lifts, 'Overhead Press (Barbell)') as LiftStatus).advice.kind).toBe('ease-off');
  });

  it('gives too little history no state rather than a guess', () => {
    const few = run(weekly('Squat (Barbell)', [100, 105, 110])).summary;
    expect(few.lifts[0]?.state).toBe('thin');
    expect(few.lifts[0]?.changeKg).toBeNull();
  });

  it('leaves out a lift that is no longer being trained', () => {
    const old = weekly('Leg Press', [100, 105, 110, 115, 120]);
    const current = weekly('Squat (Barbell)', climb, 5, new Date(2024, 2, 4));
    const names = run([...old, ...current]).summary.lifts.map((l) => l.name);
    expect(names).toEqual(['Squat (Barbell)']);
  });

  it('only looks at the recent window', () => {
    // A year of decline, then twelve weeks of steady gains: now is what counts.
    const before = weekly('Squat (Barbell)', Array.from({ length: 40 }, (_, i) => 140 - i), 5, new Date(2023, 0, 2));
    const now = weekly('Squat (Barbell)', climb, 5, new Date(2023, 9, 30));
    const status = run([...before, ...now]).summary.lifts[0] as LiftStatus;
    expect(status.state).toBe('progressing');
    expect(status.sessions).toBeLessThanOrEqual(13);
  });

  it('tracks a lift trained only in high reps through the index, and ignores warm-ups', () => {
    const rows = weekly('Lateral Raise (Dumbbell)', [8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 12], 15);
    // A heavy warm-up must not become the session's best.
    rows.push({ ...rows[0], setOrder: 'W', weight: 40, reps: 5 });
    const status = run(rows).summary.lifts[0] as LiftStatus;
    expect(status.metric).toBe('index');
    expect(status.state).toBe('progressing');
    expect(status.series[0]).toBeCloseTo(8 * 1.5, 5);
  });

  it('speaks of reps, not plates, on a bodyweight movement', () => {
    const status = run(weekly('Pull Up', new Array(12).fill(0), 8), {
      'Pull Up': { loadType: 'bodyweight-plus' },
    }).summary.lifts[0] as LiftStatus;
    expect(status.state).toBe('stalled');
    expect(status.top).toMatchObject({ loadKg: 80, reps: 8, bodyweightRelative: true });
    expect(status.advice).toEqual({ kind: 'add-reps', fromReps: 8, toReps: 10 });
  });

  it('has nothing to say about an empty corpus', () => {
    expect(liftStatuses([], () => undefined)).toEqual({
      lifts: [],
      counts: { regressing: 0, stalled: 0, progressing: 0, unclear: 0, thin: 0 },
      asOf: null,
    });
  });
});

describe('nextLoadKg', () => {
  it('steps by a plate pair, a dumbbell, or about 2.5% on a heavy lift', () => {
    expect(nextLoadKg(100, 'barbell', 'kg')).toBe(102.5);
    expect(nextLoadKg(20, 'dumbbell', 'kg')).toBe(21);
    expect(nextLoadKg(200, 'barbell', 'kg')).toBe(205);
    expect(nextLoadKg(100, 'barbell', 'lb') / 0.45359237).toBeCloseTo(225.46, 1);
  });
});

describe('weeklySetsHistory', () => {
  it('counts hard sets per 7-day window with the newest window last', () => {
    // Three sets of squats a week for eight weeks, then six a week for four.
    const rows: RowSpec[] = [];
    for (let w = 0; w < 12; w++) {
      const sets = w < 8 ? 3 : 6;
      for (let i = 1; i <= sets; i++) {
        rows.push({ date: iso(new Date(2024, 0, 1 + w * 7)), workout: 'W', exercise: 'Squat (Barbell)', setOrder: i, weight: 100, reps: 5 });
      }
    }
    const { enriched, lookup, summary } = run(rows);
    const history = weeklySetsHistory(fatigueStimuli(enriched, lookup), summary.asOf as Date, 12);
    const quads = history.find((h) => h.muscle === 'quads');
    expect(quads?.weeks).toHaveLength(12);
    expect(quads?.weeks[11]).toBeCloseTo(6, 5);
    expect(quads?.weeks[0]).toBeCloseTo(3, 5);
    expect(quads?.recent).toBeCloseTo(6, 5);
    expect(quads?.prior).toBeCloseTo(3, 5);
    expect(quads?.status).toBe('under');
    // Secondary muscles get half a set each, and untrained ones are absent.
    expect(history.find((h) => h.muscle === 'glutes')?.recent).toBeCloseTo(3, 5);
    expect(history.find((h) => h.muscle === 'biceps')).toBeUndefined();
    expect(history[0]?.muscle).toBe('quads');
  });
});
