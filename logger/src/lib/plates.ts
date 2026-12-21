import type { WeightUnit } from '../../../src/model/types';

/**
 * Loading a bar, and warming up to a weight. Both work in the DISPLAY unit,
 * because plates come in round kilos or round pounds, never a conversion.
 */

export const PLATES: Record<WeightUnit, number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
  lb: [45, 35, 25, 10, 5, 2.5],
};
export const BAR: Record<WeightUnit, number[]> = { kg: [20, 15, 10], lb: [45, 35, 15] };
const STEP: Record<WeightUnit, number> = { kg: 2.5, lb: 5 };

export type PlateLoad = {
  /** Plates on ONE side, heaviest first. */
  perSide: number[];
  /** What the listed plates cannot make up, in total across both sides. 0 when it loads exactly. */
  remainder: number;
};

/** Greedy from the heaviest plate. Null when the target is lighter than the bar. */
export function platesPerSide(total: number, bar: number, unit: WeightUnit): PlateLoad | null {
  if (total < bar) return null;
  let side = (total - bar) / 2;
  const perSide: number[] = [];
  for (const plate of PLATES[unit]) {
    while (side >= plate - 1e-9) {
      perSide.push(plate);
      side -= plate;
    }
  }
  return { perSide, remainder: Math.round(side * 2 * 1000) / 1000 };
}

const round = (value: number, unit: WeightUnit) => Math.round(value / STEP[unit]) * STEP[unit];

/**
 * A ramp to a working weight: the empty bar (when there is one), then 40%, 60%
 * and 80%, with the reps falling as the load rises so the warm-up costs
 * nothing. Steps that round onto each other or onto the working weight are
 * dropped, so a light lift gets a short ramp instead of four near-identical sets.
 */
export function warmupSets(work: number, bar: number, unit: WeightUnit): Array<{ weight: number; reps: number }> {
  const out: Array<{ weight: number; reps: number }> = [];
  const add = (weight: number, reps: number) => {
    const w = Math.max(bar, round(weight, unit));
    if (w <= 0 || w >= work || out.some((s) => s.weight === w)) return;
    out.push({ weight: w, reps });
  };
  if (bar > 0) add(bar, 10);
  add(work * 0.4, 5);
  add(work * 0.6, 3);
  add(work * 0.8, 2);
  return out;
}
