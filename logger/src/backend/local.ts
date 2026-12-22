import { del, get, set } from 'idb-keyval';
import {
  DEFAULT_PROFILE,
  type BodyweightEntry,
  type CustomExercise,
  type Profile,
  type Routine,
  type User,
  type WorkoutDoc,
} from '../model';
import { BackendError, MIN_PASSWORD, type Backend } from './types';

/**
 * The stand-in used when no Supabase project is configured: the same interface,
 * kept in this browser's IndexedDB. Any email and password "signs in".
 *
 * It exists so the app can be developed, demoed and tested with no account and
 * no network. It is not a second product: nothing here syncs anywhere.
 */

const USER_KEY = 'stronglog:local-user';

export class LocalBackend implements Backend {
  readonly mode = 'local' as const;
  private user: User | null = null;
  private listeners = new Set<(user: User | null) => void>();

  /**
   * `fixedUser` is the demo account: already signed in, and never written to
   * the stored sign-in, so trying the demo does not disturb a real local user.
   */
  constructor(private readonly fixedUser: User | null = null) {
    if (fixedUser) {
      this.user = fixedUser;
      return;
    }
    try {
      const raw = localStorage.getItem(USER_KEY);
      if (raw) this.user = JSON.parse(raw) as User;
    } catch {
      this.user = null;
    }
  }

  private key(name: string): string {
    if (!this.user) throw new BackendError('You are signed out.', 401);
    return 'stronglog:' + this.user.id + ':' + name;
  }

  currentUser(): User | null {
    return this.user;
  }

  onAuthChange(listener: (user: User | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setUser(user: User | null): void {
    this.user = user;
    if (this.fixedUser) {
      /* nothing stored: the demo account lasts as long as the demo flag */
    } else if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
    for (const l of this.listeners) l(user);
  }

  async signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }> {
    await this.signIn(email, password);
    return { needsConfirmation: false };
  }

  async signIn(email: string, password: string): Promise<void> {
    if (!email.includes('@')) throw new BackendError('Enter an email address.');
    if (password.length < MIN_PASSWORD) throw new BackendError('Password should be at least ' + MIN_PASSWORD + ' characters.');
    // The id is the address, so "signing in" again finds the same data.
    this.setUser({ id: email.trim().toLowerCase(), email: email.trim() });
  }

  async signOut(): Promise<void> {
    this.setUser(null);
  }

  async requestPasswordReset(): Promise<void> {
    /* nothing to reset: any password signs in here */
  }

  async updatePassword(): Promise<void> {
    /* likewise */
  }

  async deleteAccount(): Promise<void> {
    await this.deleteAllData();
    this.setUser(null);
  }

  async deleteAllData(): Promise<void> {
    for (const name of ['profile', 'workouts', 'exercises', 'routines', 'bodyweight']) await del(this.key(name));
  }

  async getProfile(): Promise<Profile> {
    return { ...DEFAULT_PROFILE, ...(await get<Partial<Profile>>(this.key('profile'))) };
  }

  async saveProfile(profile: Profile): Promise<void> {
    await set(this.key('profile'), profile);
  }

  async listWorkouts(): Promise<WorkoutDoc[]> {
    const all = (await get<WorkoutDoc[]>(this.key('workouts'))) ?? [];
    return [...all].sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
  }

  async saveWorkouts(workouts: WorkoutDoc[]): Promise<void> {
    const byId = new Map((await this.listWorkouts()).map((w) => [w.id, w]));
    for (const w of workouts) byId.set(w.id, w);
    await set(this.key('workouts'), [...byId.values()]);
  }

  async deleteWorkout(id: string): Promise<void> {
    await set(this.key('workouts'), (await this.listWorkouts()).filter((w) => w.id !== id));
  }

  async listExercises(): Promise<CustomExercise[]> {
    return (await get<CustomExercise[]>(this.key('exercises'))) ?? [];
  }

  async saveExercises(exercises: CustomExercise[]): Promise<void> {
    const byName = new Map((await this.listExercises()).map((e) => [e.name, e]));
    for (const e of exercises) byName.set(e.name, e);
    await set(this.key('exercises'), [...byName.values()]);
  }

  async deleteExercise(name: string): Promise<void> {
    await set(this.key('exercises'), (await this.listExercises()).filter((e) => e.name !== name));
  }

  async listRoutines(): Promise<Routine[]> {
    return (await get<Routine[]>(this.key('routines'))) ?? [];
  }

  async saveRoutine(routine: Routine): Promise<void> {
    await set(this.key('routines'), [...(await this.listRoutines()).filter((r) => r.id !== routine.id), routine]);
  }

  async deleteRoutine(id: string): Promise<void> {
    await set(this.key('routines'), (await this.listRoutines()).filter((r) => r.id !== id));
  }

  async listBodyweight(): Promise<BodyweightEntry[]> {
    const all = (await get<BodyweightEntry[]>(this.key('bodyweight'))) ?? [];
    return [...all].sort((a, b) => a.date.localeCompare(b.date));
  }

  async saveBodyweight(entries: BodyweightEntry[]): Promise<void> {
    const byDate = new Map((await this.listBodyweight()).map((e) => [e.date, e]));
    for (const e of entries) byDate.set(e.date, e);
    await set(this.key('bodyweight'), [...byDate.values()]);
  }

  async deleteBodyweight(date: string): Promise<void> {
    await set(this.key('bodyweight'), (await this.listBodyweight()).filter((e) => e.date !== date));
  }

  async deleteAllBodyweight(): Promise<void> {
    await del(this.key('bodyweight'));
  }
}
