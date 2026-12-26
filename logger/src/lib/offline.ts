import { del } from 'idb-keyval';
import type { WorkoutDoc } from '../model';

/**
 * The outbox: finished workouts that could not be sent yet.
 *
 * It lives in localStorage rather than IndexedDB because it must be written
 * synchronously, in the same tick as "Finish" -- a phone that locks or a tab
 * that is swiped away a moment later must already have it on disk.
 */

const KEY = 'stronglog:outbox:';

/** `fetch` rejects with a TypeError when the request never left; the browser's own flag covers the rest. */
export function isNetworkError(err: unknown): boolean {
  return err instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

export function readOutbox(userId: string): WorkoutDoc[] {
  try {
    const raw = localStorage.getItem(KEY + userId);
    return raw ? (JSON.parse(raw) as WorkoutDoc[]) : [];
  } catch {
    return [];
  }
}

export function writeOutbox(userId: string, docs: WorkoutDoc[]): void {
  try {
    if (docs.length > 0) localStorage.setItem(KEY + userId, JSON.stringify(docs));
    else localStorage.removeItem(KEY + userId);
  } catch {
    /* storage full or blocked: the workout is still in memory for this visit */
  }
}

/**
 * Remove what this device holds for an account: the in-progress workout, the
 * outbox and the offline copy. Called when the account is deleted, so nothing
 * of it lingers in the browser.
 */
export async function clearDeviceCopy(userId: string): Promise<void> {
  try {
    localStorage.removeItem(KEY + userId);
    localStorage.removeItem('stronglog:active:' + userId);
    localStorage.removeItem('stronglog:rest:' + userId);
  } catch {
    /* storage blocked */
  }
  await del('stronglog:cache:' + userId).catch(() => undefined);
}

/** `incoming` laid over `base` by id, oldest first. The later argument wins. */
export function mergeWorkouts(base: readonly WorkoutDoc[], incoming: readonly WorkoutDoc[]): WorkoutDoc[] {
  const byId = new Map(base.map((w) => [w.id, w]));
  for (const w of incoming) byId.set(w.id, w);
  return [...byId.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
}
