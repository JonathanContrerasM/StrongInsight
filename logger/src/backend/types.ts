import type { BodyweightEntry, CustomExercise, Profile, Routine, User, WorkoutDoc } from '../model';

/**
 * Everything StrongLog asks of a server, and nothing else.
 *
 * Two implementations: Supabase over plain `fetch`, and an in-browser stand-in
 * used in development and tests. The views only ever see this interface, so
 * moving to a different backend later is one new file.
 */
export interface Backend {
  readonly mode: 'supabase' | 'local';

  /** The signed-in user, read synchronously from the stored session. */
  currentUser(): User | null;
  onAuthChange(listener: (user: User | null) => void): () => void;
  /** `needsConfirmation` is true when the account exists but the email link has not been clicked. */
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /**
   * Adopt a session delivered in the URL fragment by an email link. 'recovery'
   * means it was a password-reset link: the user is signed in and must now
   * choose a new password.
   */
  /** `other-account`: the link was for a different account than the one signed in, and was ignored. */
  completeRedirect?(hash: string): Promise<'none' | 'signed-in' | 'recovery' | 'other-account'>;
  /**
   * Passkeys: signing in with Face ID, a fingerprint or the device PIN instead
   * of typing the password. On top of the password, never instead of it -- the
   * password is how you get in on a new phone. Absent on a backend that has no
   * accounts to protect.
   */
  /** Whether this browser can do it at all. */
  passkeysSupported?(): boolean;
  signInWithPasskey?(): Promise<void>;
  /** Add one for the signed-in account, on this device. */
  addPasskey?(): Promise<Passkey>;
  /** Oldest first. */
  listPasskeys?(): Promise<Passkey[]>;
  removePasskey?(id: string): Promise<void>;

  /** Email a password-reset link. Resolves the same way whether or not the address has an account. */
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  /** Delete the account and everything stored under it. Irreversible. */
  deleteAccount(): Promise<void>;
  /**
   * Delete everything stored under the account -- workouts, routines, custom
   * exercises, weigh-ins and the profile -- and keep the account itself, still
   * signed in. Irreversible.
   */
  deleteAllData(): Promise<void>;

  getProfile(): Promise<Profile>;
  saveProfile(profile: Profile): Promise<void>;

  /**
   * The "Rest over" notification. Absent on a backend with no server to send
   * one. The key is what the browser subscribes with; an alert replaces the one
   * before it, and null withdraws it.
   */
  restAlertKey?(): Promise<string>;
  setRestAlert?(alert: RestAlert | null): Promise<void>;

  /** Oldest first. */
  listWorkouts(): Promise<WorkoutDoc[]>;
  /** Insert or overwrite by id. */
  saveWorkouts(workouts: WorkoutDoc[]): Promise<void>;
  deleteWorkout(id: string): Promise<void>;

  listExercises(): Promise<CustomExercise[]>;
  saveExercises(exercises: CustomExercise[]): Promise<void>;
  deleteExercise(name: string): Promise<void>;

  listRoutines(): Promise<Routine[]>;
  saveRoutine(routine: Routine): Promise<void>;
  deleteRoutine(id: string): Promise<void>;

  /** Oldest first. */
  listBodyweight(): Promise<BodyweightEntry[]>;
  /** Insert or overwrite by date. */
  saveBodyweight(entries: BodyweightEntry[]): Promise<void>;
  deleteBodyweight(date: string): Promise<void>;
  /** Every weigh-in, e.g. after importing the wrong file. Nothing else is touched. */
  deleteAllBodyweight(): Promise<void>;
}

/** A failure worth showing the user as-is. */
/** One passkey registered to the account. `name` is what the server made of the device, e.g. "iCloud Keychain". */
export type Passkey = { id: string; name: string; createdAt: string; lastUsedAt: string | null };

/** Where the device is reached, and when (epoch ms). */
export type RestAlert = { endpoint: string; endsAt: number };

/** Shortest password the app lets someone choose. Supabase has its own minimum; set it to match. */
export const MIN_PASSWORD = 8;

export class BackendError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
    this.name = 'BackendError';
  }
}
