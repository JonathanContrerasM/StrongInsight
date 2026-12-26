import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadRest, storeRest } from './rest';

// Node's own `localStorage` global is undefined here; use a plain one, as store.test.tsx does.
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
});
afterEach(() => kept.clear());

describe('the rest countdown on the device', () => {
  const rest = { workoutId: 'w', endsAt: 10_000, total: 90 };
  it('comes back while it is running, for the same account only', () => {
    storeRest('u', rest);
    expect(loadRest('u', 9_000)).toEqual(rest);
    expect(loadRest('other', 9_000)).toBeNull();
  });
  it('is gone once it has run out or been skipped', () => {
    storeRest('u', rest);
    expect(loadRest('u', 10_000)).toBeNull();
    storeRest('u', null);
    expect(loadRest('u', 9_000)).toBeNull();
  });
});
