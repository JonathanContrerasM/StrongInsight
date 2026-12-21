import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { backend } from '../backend';
import { DEFAULT_PROFILE, type CustomExercise, type Profile, type User, type WorkoutDoc } from '../model';
import { loadActive, storeActive, type ActiveWorkout } from '../lib/active';
import { buildLibrary, type LibraryEntry } from '../lib/library';

/**
 * Everything the screens share, loaded once per sign-in.
 *
 * The whole history is held in memory: it is what the "previous" column, the
 * library's ordering and the hand-off all read, and a few thousand small
 * documents is nothing. Writes go to the backend first and to memory only once
 * they succeeded, so the screen never shows something the server refused.
 */
type Store = {
  user: User;
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  profile: Profile;
  /** Oldest first. */
  workouts: WorkoutDoc[];
  custom: CustomExercise[];
  library: LibraryEntry[];
  active: ActiveWorkout | null;
  setActive: (next: ActiveWorkout | null | ((cur: ActiveWorkout | null) => ActiveWorkout | null)) => void;
  saveProfile: (profile: Profile) => Promise<void>;
  saveWorkouts: (docs: WorkoutDoc[]) => Promise<void>;
  deleteWorkout: (id: string) => Promise<void>;
  saveExercise: (exercise: CustomExercise) => Promise<void>;
  deleteExercise: (name: string) => Promise<void>;
  reload: () => void;
};

const Ctx = createContext<Store | null>(null);

function sorted(list: WorkoutDoc[]): WorkoutDoc[] {
  return [...list].sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
}

export function StoreProvider({ user, children }: { user: User; children: ReactNode }) {
  const [status, setStatus] = useState<Store['status']>('loading');
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [workouts, setWorkouts] = useState<WorkoutDoc[]>([]);
  const [custom, setCustom] = useState<CustomExercise[]>([]);
  const [active, setActiveState] = useState<ActiveWorkout | null>(() => loadActive(user.id));
  const [attempt, setAttempt] = useState(0);
  const userId = useRef(user.id);
  userId.current = user.id;

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    Promise.all([backend.getProfile(), backend.listWorkouts(), backend.listExercises()]).then(
      ([p, w, c]) => {
        if (cancelled) return;
        setProfile(p);
        setWorkouts(sorted(w));
        setCustom(c);
        setStatus('ready');
      },
      (err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setStatus('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [user.id, attempt]);

  const setActive = useCallback<Store['setActive']>((next) => {
    setActiveState((cur) => {
      const value = typeof next === 'function' ? next(cur) : next;
      storeActive(userId.current, value);
      return value;
    });
  }, []);

  const saveProfile = useCallback(async (next: Profile) => {
    await backend.saveProfile(next);
    setProfile(next);
  }, []);

  const saveWorkouts = useCallback(async (docs: WorkoutDoc[]) => {
    await backend.saveWorkouts(docs);
    setWorkouts((cur) => {
      const byId = new Map(cur.map((w) => [w.id, w]));
      for (const d of docs) byId.set(d.id, d);
      return sorted([...byId.values()]);
    });
  }, []);

  const deleteWorkout = useCallback(async (id: string) => {
    await backend.deleteWorkout(id);
    setWorkouts((cur) => cur.filter((w) => w.id !== id));
  }, []);

  const saveExercise = useCallback(async (exercise: CustomExercise) => {
    await backend.saveExercises([exercise]);
    setCustom((cur) => [...cur.filter((c) => c.name !== exercise.name), exercise]);
  }, []);

  const deleteExercise = useCallback(async (name: string) => {
    await backend.deleteExercise(name);
    setCustom((cur) => cur.filter((c) => c.name !== name));
  }, []);

  const library = useMemo(() => buildLibrary(workouts, custom), [workouts, custom]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  const value: Store = {
    user,
    status,
    error,
    profile,
    workouts,
    custom,
    library,
    active,
    setActive,
    saveProfile,
    saveWorkouts,
    deleteWorkout,
    saveExercise,
    deleteExercise,
    reload,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const store = useContext(Ctx);
  if (!store) throw new Error('useStore outside StoreProvider');
  return store;
}
