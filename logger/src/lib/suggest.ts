import type { LoggedSet } from '../model';

type Values = Pick<LoggedSet, 'weightKg' | 'reps' | 'seconds' | 'distanceKm'>;

const entered = (s: LoggedSet) =>
  s.done || s.weightKg !== null || s.reps !== null || s.seconds !== null || (s.distanceKm ?? null) !== null;

/**
 * The greyed values offered in each set's empty boxes, which ticking accepts.
 *
 * A working set follows the working set above it in THIS session: after 6 x 80
 * the next row offers 6 x 80, whatever last time's second set was. Until
 * something has been entered, and for warm-ups and drop sets (whose load is
 * meant to differ from the row above), it is last time's matching set.
 *
 * `previous` is already lined up with `sets` (alignPrevious).
 */
export function suggestSets(
  sets: readonly LoggedSet[],
  previous: ReadonlyArray<LoggedSet | undefined>,
): Array<Values | undefined> {
  let above: Values | undefined;
  return sets.map((s, i) => {
    const straight = s.type === 'normal' || s.type === 'failure';
    const offer = straight && above ? above : previous[i];
    if (straight && entered(s)) {
      // A ticked set is a fact, blanks included. One still being typed is
      // completed by what its own empty boxes are offering.
      above = s.done
        ? s
        : {
            weightKg: s.weightKg ?? offer?.weightKg ?? null,
            reps: s.reps ?? offer?.reps ?? null,
            seconds: s.seconds ?? offer?.seconds ?? null,
            distanceKm: s.distanceKm ?? offer?.distanceKm ?? null,
          };
    }
    return offer;
  });
}
