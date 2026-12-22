import { useCallback, useState } from 'react';

/**
 * State that outlives the component holding it, for as long as the page is open.
 *
 * A list's filter is typed, a row is opened, and coming back should find the
 * filter still there. The list unmounts in between, so `useState` forgets; this
 * keeps the value in a module-level map under a key the caller picks.
 *
 * Deliberately not stored anywhere: a reload starts clean, which is what a
 * search box is expected to do, and a search term is not worth persisting.
 */
const remembered = new Map<string, unknown>();

export function useRemembered<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => (remembered.has(key) ? (remembered.get(key) as T) : initial));
  const set = useCallback(
    (next: T) => {
      remembered.set(key, next);
      setValue(next);
    },
    [key],
  );
  return [value, set];
}

/** Drop everything remembered: on sign-out, so one account's search is not the next one's. */
export function forgetRemembered(): void {
  remembered.clear();
}
