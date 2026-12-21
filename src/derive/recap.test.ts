import { describe, expect, it } from 'vitest';
import { parseCsv } from '../ingest/parseCsv';
import { guessMeta } from '../meta/guessMeta';
import { enrich, makeCsv, type RowSpec } from '../test/helpers';
import type { ExerciseMeta } from '../model/types';
import { recap, recapTitle } from './recap';
import { liftStatuses, weeklySetsHistory } from './liftStatus';
import { fatigueStimuli } from './recovery';
import { muscleFrequency } from './frequency';
import { records } from './records';
import { SUMMARY_PROMPT, trainingSummary } from './aiSummary';

const iso = (d: Date) =>
  d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' 18:00:00';

/** Twelve Mondays of squats climbing 100 -> 122, three sets, plus a warm-up and pull ups. */
function rows(): RowSpec[] {
  const out: RowSpec[] = [];
  for (let w = 0; w < 12; w++) {
    const date = iso(new Date(2024, 0, 1 + w * 7));
    out.push({ date, workout: 'A', duration: '1h', exercise: 'Squat (Barbell)', setOrder: 'W', weight: 60, reps: 5 });
    for (let i = 1; i <= 3; i++) {
      out.push({ date, workout: 'A', duration: '1h', exercise: 'Squat (Barbell)', setOrder: i, weight: 100 + w * 2, reps: 5 });
    }
    out.push({ date, workout: 'A', duration: '1h', exercise: 'Pull Up', setOrder: 1, weight: 0, reps: 8 });
  }
  return out;
}

function corpus() {
  const parsed = parseCsv(makeCsv(rows()));
  const meta: Record<string, ExerciseMeta> = {};
  for (const n of new Set(parsed.sets.map((s) => s.exerciseName))) meta[n] = guessMeta(n);
  meta['Pull Up'] = { ...(meta['Pull Up'] as ExerciseMeta), loadType: 'bodyweight-plus' };
  const lookup = (n: string) => meta[n];
  return { sets: enrich(parsed.sets, meta, [], 80), workouts: parsed.workouts, lookup };
}

describe('recap', () => {
  const { sets, workouts } = corpus();
  const r = recap(sets, workouts, 1);

  it('counts sessions, working sets, time and volume with bodyweight in it', () => {
    expect(r?.sessions).toBe(12);
    expect(r?.trainedDays).toBe(12);
    expect(r?.sets).toBe(48);
    expect(r?.hours).toBe(12);
    expect(r?.exercises).toBe(2);
    // Squats (warm-ups included, as everywhere else) plus pull ups at 80 kg bodyweight.
    const squats = Array.from({ length: 12 }, (_, w) => 3 * 5 * (100 + w * 2) + 5 * 60).reduce((a, b) => a + b, 0);
    expect(r?.volumeKg).toBeCloseTo(squats + 12 * 8 * 80, 5);
  });

  it('names the most-trained lifts, the heaviest set and the biggest gain', () => {
    expect(r?.topLifts.map((l) => [l.name, l.sets])).toEqual([
      ['Squat (Barbell)', 36],
      ['Pull Up', 12],
    ]);
    expect(r?.heaviest).toMatchObject({ name: 'Squat (Barbell)', loadKg: 122, reps: 5 });
    expect(r?.biggestGain?.name).toBe('Squat (Barbell)');
    expect(r?.biggestGain?.fraction).toBeCloseTo(0.22, 5);
  });

  it('knows when the training happened', () => {
    expect(r?.favouriteWeekday).toBe(1);
    expect(r?.longestStreakWeeks).toBe(0); // one session a week is under the two-session streak bar
    expect(r?.busiestMonth?.sessions).toBe(5);
    expect(r?.busiestMonth?.start.getMonth()).toBe(0);
  });

  it('is null for nothing, and titles a stretch by what it covers', () => {
    expect(recap([], [], 1)).toBeNull();
    const d = (y: number, m: number) => new Date(y, m, 15);
    expect(recapTitle({ from: d(2026, 0), to: d(2026, 11) })).toBe('2026');
    expect(recapTitle({ from: d(2026, 2), to: d(2026, 2) })).toBe('Mar 2026');
    expect(recapTitle({ from: d(2025, 10), to: d(2026, 1) })).toBe('Nov 2025 – Feb 2026');
  });
});

describe('trainingSummary', () => {
  const { sets, workouts, lookup } = corpus();
  const status = liftStatuses(sets, lookup);
  const text = trainingSummary({
    recap: recap(sets, workouts, 1)!,
    status,
    muscleSets: weeklySetsHistory(fatigueStimuli(sets, lookup), status.asOf as Date),
    frequency: muscleFrequency(sets, lookup, 1),
    records: records(sets),
    findings: [],
    bodyweightKg: null,
    unit: 'kg',
  });

  it('opens with the question and carries the computed states, not raw sets', () => {
    expect(text.startsWith(SUMMARY_PROMPT)).toBe(true);
    expect(text).toContain('Period: 2024-01-01 to 2024-03-18');
    expect(text).toMatch(/\| Squat \(Barbell\) \| progressing \| 1\d\d\.\d kg to 1\d\d\.\d kg \| 122\.0 kg x 5 \| 12 \|/);
    expect(text).toMatch(/\| Pull Up \| stalled .* \| bodyweight x 8 \|/);
    expect(text).toContain('| quads |');
    expect(text).toContain('## Most recent personal records');
    expect(text).toContain('Bodyweight: not recorded');
    expect(text).toContain('## How these numbers were computed');
    // A summary, not a dump: far shorter than the 60 rows it came from.
    expect(text.split('\n').length).toBeLessThan(70);
  });

  it('converts to pounds when asked', () => {
    const lb = trainingSummary({
      recap: recap(sets, workouts, 1)!,
      status,
      muscleSets: [],
      frequency: [],
      records: [],
      findings: [],
      bodyweightKg: 80,
      unit: 'lb',
    });
    expect(lb).toContain('Weights in lb');
    expect(lb).toContain('Bodyweight: 176.4 lb');
    expect(lb).toContain('269.0 lb x 5');
  });
});
