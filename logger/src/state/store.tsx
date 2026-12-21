import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { get, set } from 'idb-keyval';
import { backend } from '../backend';
import {
  DEFAULT_PROFILE,
  type BodyweightEntry,
  type CustomExercise,
  type Profile,
  type Routine,
  type User,
  type WorkoutDoc,
} from '../model';
import { loadActive, storeActive, type ActiveWorkout } from '../lib/active';
import { buildLibrary, type LibraryEntry } from '../lib/library';
import { isNetworkError, mergeWorkouts, readOutbox, writeOutbox } from '../lib/offline';

/**
 * Everything the screens share, loaded once per sign-in.
 *
 * The whole history is held in memory: it is what the "previous" column, the
 * library's ordering and the hand-off all read, and a few thousand small
 * documents is nothing. Writes go to the backend first and to memory only once
 * they succeeded, so the screen never shows something the server refused.
 *
 * Two things make it usable with no signal, which is where it is used:
 *
 *  - A copy of the last loaded state is kept on the device. If the server
 *    cannot be reached at start-up, the app opens from that copy.
 *  - A finished workout that cannot be sent goes to an outbox on the device and
 *    is sent when the connection returns. That is the ONE write allowed to
 *    succeed offline; everything else reports the failure, because pretending a
 *    deleted workout or an edited profile was saved would be a lie.
 */
type Snapshot = {
  profile: Profile;
  workouts: WorkoutDoc[];
  custom: CustomExercise[];
  routines: Routine[];
  bodyweight: BodyweightEntry[];
};

type Store = Snapshot & {
  user: User;
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  /** True when the screen is showing the device's copy because the server was unreachable. */
  offline: boolean;
  /** Finished workouts waiting to be sent. */
  pending: number;
  library: LibraryEntry[];
  active: ActiveWorkout | null;
  setActive: (next: ActiveWorkout | null | ((cur: ActiveWorkout | null) => ActiveWorkout | null)) => void;
  saveProfile: (profile: Profile) => Promise<void>;
  saveWorkouts: (docs: WorkoutDoc[]) => Promise<void>;
  deleteWorkout: (id: string) => Promise<void>;
  saveExercise: (exercise: CustomExercise) => Promise<void>;
  deleteExercise: (name: string) => Promise<void>;
  saveRoutine: (routine: Routine) => Promise<void>;
  deleteRoutine: (id: string) => Promise<void>;
  /** One weigh-in or a whole imported file; a later entry for the same day replaces the earlier one. */
  saveBodyweight: (entries: BodyweightEntry | BodyweightEntry[]) => Promise<void>;
  deleteBodyweight: (date: string) => Promise<void>;
  /** Every weigh-in; workouts and everything else stay. */
  deleteAllBodyweight: () => Promise<void>;
  /**
   * Everything in the account, gone; the account stays. The device's copies go
   * with it: the outbox, the workout in progress and the offline snapshot.
   */
  deleteAllData: () => Promise<void>;
  reload: () => void;
};

const Ctx = createContext<Store | null>(null);
const EMPTY: Snapshot = { profile: DEFAULT_PROFILE, workouts: [], custom: [], routines: [], bodyweight: [] };
/** Outbox retry while something is waiting. The `online` event covers the common case. */
const RETRY_MS = 30_000;

export function StoreProvider({ user, children }: { user: User; children: ReactNode }) {
  const [status, setStatus] = useState<Store['status']>('loading');
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [snap, setSnap] = useState<Snapshot>(EMPTY);
  const [pending, setPending] = useState(() => readOutbox(user.id).length);
  const [active, setActiveState] = useState<ActiveWorkout | null>(() => loadActive(user.id));
  const [attempt, setAttempt] = useState(0);
  const cacheKey = 'stronglog:cache:' + user.id;
  const ready = useRef(false);

  /** Send whatever is waiting. Quietly gives up while still offline. */
  const flush = useCallback(async () => {
    const waiting = readOutbox(user.id);
    if (waiting.length === 0) return;
    try {
      await backend.saveWorkouts(waiting);
      // Only drop what was sent: a workout finished during the request stays queued.
      const sent = new Set(waiting.map((w) => w.id + w.updatedAt));
      const left = readOutbox(user.id).filter((w) => !sent.has(w.id + w.updatedAt));
      writeOutbox(user.id, left);
      setPending(left.length);
      if (left.length === 0) setOffline(false);
    } catch {
      /* still unreachable: the next trigger tries again */
    }
  }, [user.id]);

  useEffect(() => {
    let cancelled = false;
    ready.current = false;
    setStatus('loading');
    setError(null);
    Promise.all([
      backend.getProfile(),
      backend.listWorkouts(),
      backend.listExercises(),
      backend.listRoutines(),
      backend.listBodyweight(),
    ]).then(
      ([profile, workouts, custom, routines, bodyweight]) => {
        if (cancelled) return;
        // Anything still in the outbox is newer than what the server just returned.
        setSnap({ profile, workouts: mergeWorkouts(workouts, readOutbox(user.id)), custom, routines, bodyweight });
        setOffline(false);
        setStatus('ready');
        ready.current = true;
        void flush();
      },
      async (err: unknown) => {
        const cached = isNetworkError(err) ? await get<Snapshot>(cacheKey).catch(() => undefined) : undefined;
        if (cancelled) return;
        if (cached) {
          setSnap({ ...EMPTY, ...cached, workouts: mergeWorkouts(cached.workouts, readOutbox(user.id)) });
          setOffline(true);
          setStatus('ready');
          ready.current = true;
          return;
        }
        setError(err instanceof Error ? err.message : String(err));
        setStatus('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [user.id, attempt, cacheKey, flush]);

  // Keep the device copy current. Skipped until the first load, so an empty
  // start-up state can never overwrite a good copy.
  useEffect(() => {
    if (ready.current) void set(cacheKey, snap).catch(() => undefined);
  }, [snap, cacheKey]);

  useEffect(() => {
    const onOnline = () => {
      void flush();
      // Coming back online is also the moment to replace the device copy with the truth.
      if (offline) setAttempt((n) => n + 1);
    };
    window.addEventListener('online', onOnline);
    const timer = pending > 0 ? window.setInterval(() => void flush(), RETRY_MS) : undefined;
    return () => {
      window.removeEventListener('online', onOnline);
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [flush, pending, offline]);

  const setActive = useCallback<Store['setActive']>(
    (next) => {
      setActiveState((cur) => {
        const value = typeof next === 'function' ? next(cur) : next;
        storeActive(user.id, value);
        return value;
      });
    },
    [user.id],
  );

  const patch = (fn: (s: Snapshot) => Partial<Snapshot>) => setSnap((s) => ({ ...s, ...fn(s) }));

  const saveProfile = useCallback(async (profile: Profile) => {
    await backend.saveProfile(profile);
    patch(() => ({ profile }));
  }, []);

  const saveWorkouts = useCallback(
    async (docs: WorkoutDoc[]) => {
      try {
        await backend.saveWorkouts(docs);
      } catch (err) {
        // A session logged in a basement must not be lost to the lack of a signal.
        // A bulk import is different: it can simply be dropped on the page again.
        if (!isNetworkError(err) || docs.some((d) => d.source === 'import')) throw err;
        const waiting = mergeWorkouts(readOutbox(user.id), docs);
        writeOutbox(user.id, waiting);
        setPending(waiting.length);
        setOffline(true);
      }
      patch((s) => ({ workouts: mergeWorkouts(s.workouts, docs) }));
    },
    [user.id],
  );

  const deleteWorkout = useCallback(
    async (id: string) => {
      const waiting = readOutbox(user.id);
      if (waiting.some((w) => w.id === id)) {
        // Never sent: removing it from the outbox is the whole deletion.
        const left = waiting.filter((w) => w.id !== id);
        writeOutbox(user.id, left);
        setPending(left.length);
      }
      await backend.deleteWorkout(id);
      patch((s) => ({ workouts: s.workouts.filter((w) => w.id !== id) }));
    },
    [user.id],
  );

  const saveExercise = useCallback(async (exercise: CustomExercise) => {
    await backend.saveExercises([exercise]);
    patch((s) => ({ custom: [...s.custom.filter((c) => c.name !== exercise.name), exercise] }));
  }, []);

  const deleteExercise = useCallback(async (name: string) => {
    await backend.deleteExercise(name);
    patch((s) => ({ custom: s.custom.filter((c) => c.name !== name) }));
  }, []);

  const saveRoutine = useCallback(async (routine: Routine) => {
    await backend.saveRoutine(routine);
    patch((s) => ({
      routines: [...s.routines.filter((r) => r.id !== routine.id), routine].sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }, []);

  const deleteRoutine = useCallback(async (id: string) => {
    await backend.deleteRoutine(id);
    patch((s) => ({ routines: s.routines.filter((r) => r.id !== id) }));
  }, []);

  const saveBodyweight = useCallback(async (entries: BodyweightEntry | BodyweightEntry[]) => {
    const list = Array.isArray(entries) ? entries : [entries];
    if (list.length === 0) return;
    await backend.saveBodyweight(list);
    patch((s) => {
      const byDate = new Map(s.bodyweight.map((e) => [e.date, e]));
      for (const e of list) byDate.set(e.date, e);
      return { bodyweight: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)) };
    });
  }, []);

  const deleteBodyweight = useCallback(async (date: string) => {
    await backend.deleteBodyweight(date);
    patch((s) => ({ bodyweight: s.bodyweight.filter((e) => e.date !== date) }));
  }, []);

  const deleteAllData = useCallback(async () => {
    await backend.deleteAllData();
    // Only after the server agreed: a failure leaves the screen showing what is still there.
    writeOutbox(user.id, []);
    setPending(0);
    setOffline(false);
    setActive(null);
    setSnap(EMPTY);
  }, [user.id, setActive]);

  const deleteAllBodyweight = useCallback(async () => {
    await backend.deleteAllBodyweight();
    patch(() => ({ bodyweight: [] }));
  }, []);

  const library = useMemo(() => buildLibrary(snap.workouts, snap.custom), [snap.workouts, snap.custom]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const value: Store = {
    ...snap,
    user,
    status,
    error,
    offline,
    pending,
    library,
    active,
    setActive,
    saveProfile,
    saveWorkouts,
    deleteWorkout,
    saveExercise,
    deleteExercise,
    saveRoutine,
    deleteRoutine,
    saveBodyweight,
    deleteBodyweight,
    deleteAllBodyweight,
    deleteAllData,
    reload,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const store = useContext(Ctx);
  if (!store) throw new Error('useStore outside StoreProvider');
  return store;
}
