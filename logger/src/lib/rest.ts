/**
 * The rest countdown in progress. Kept on the device, beside the workout it
 * belongs to: changing tabs, or iOS reloading the app after a look at another
 * one, must not end a rest early.
 */
export type Rest = {
  workoutId: string;
  /** Epoch ms. */
  endsAt: number;
  /** Seconds it was started with, for the progress bar. */
  total: number;
};

const KEY = 'stronglog:rest:';

/** The stored rest, unless it has already run out: a beep for a rest long over helps nobody. */
export function loadRest(userId: string, now: number): Rest | null {
  try {
    const rest = JSON.parse(localStorage.getItem(KEY + userId) ?? 'null') as Rest | null;
    return rest && rest.endsAt > now ? rest : null;
  } catch {
    return null;
  }
}

export function storeRest(userId: string, rest: Rest | null): void {
  try {
    if (rest) localStorage.setItem(KEY + userId, JSON.stringify(rest));
    else localStorage.removeItem(KEY + userId);
  } catch {
    /* the countdown still runs in memory */
  }
}
