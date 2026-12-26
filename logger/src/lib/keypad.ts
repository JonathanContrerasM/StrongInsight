/**
 * What the in-app number pad does to the text in a box. Pure, so it is testable;
 * the pad exists because a web page can neither add a "Next" key to the phone's
 * own keyboard nor change what its "Done" does.
 */

export type PadKind = 'weight' | 'distance' | 'reps' | 'time' | 'rpe';

/** The extra key: a decimal point, a colon for m:ss, or nothing for whole reps. */
export const PAD_EXTRA: Record<PadKind, string | null> = { weight: '.', distance: '.', reps: null, time: ':', rpe: '.' };

const MAX_LENGTH = 7;

/** `fresh`: the box was only just entered, so typing replaces what it held. */
export function pressKey(text: string, key: string, fresh: boolean): string {
  const base = fresh ? '' : text;
  if (key === 'back') return base.slice(0, -1);
  if (key === '.' && /[.,]/.test(base)) return base;
  if (key === ':' && (base === '' || base.endsWith(':') || base.split(':').length > 2)) return base;
  if (key === '.' && base === '') return '0.';
  return base.length >= MAX_LENGTH ? base : base + key;
}

export function stepSize(kind: PadKind, unit: 'kg' | 'lb'): number {
  if (kind === 'weight') return unit === 'lb' ? 5 : 2.5;
  if (kind === 'distance') return 0.1;
  if (kind === 'time') return 5;
  return kind === 'rpe' ? 0.5 : 1;
}

/** One step up or down from what is in the box, or from the greyed suggestion when it is empty. */
export function stepValue(value: number | null, suggested: number | null, kind: PadKind, unit: 'kg' | 'lb', by: -1 | 1): number {
  if (kind === 'rpe') {
    // An empty RPE has nothing to step from: start where most working sets land.
    if (value === null) return 8;
    return Math.min(10, Math.max(1, value + by * 0.5));
  }
  const next = (value ?? suggested ?? 0) + by * stepSize(kind, unit);
  return Math.max(0, Math.round(next * 100) / 100);
}
