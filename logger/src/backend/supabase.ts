import {
  DEFAULT_PROFILE,
  type BodyweightEntry,
  type CustomExercise,
  type Profile,
  type Routine,
  type User,
  type WorkoutDoc,
} from '../model';
import { browserAuthenticator, type Authenticator, type Json } from '../lib/webauthn';
import { BackendError, type Backend, type Passkey, type RestAlert } from './types';

/**
 * Supabase, spoken to directly over its two HTTP APIs: GoTrue for accounts
 * (`/auth/v1`) and PostgREST for rows (`/rest/v1`).
 *
 * No SDK: this is the whole surface StrongLog uses, and it keeps the app at the
 * same handful of dependencies as StrongInsight. What the SDK would otherwise do
 * and this file therefore does itself:
 *
 *  - keeps the session in localStorage and refreshes the access token shortly
 *    before it expires, with one refresh in flight at a time;
 *  - picks the session out of the URL fragment after an email-confirmation link.
 *
 * The publishable key is public by design. Row-level security on every table is
 * what keeps one user's rows from another's -- see supabase/schema.sql.
 */

type Session = {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. */
  expiresAt: number;
  user: User;
};

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: { id: string; email?: string };
};

const SESSION_KEY = 'stronglog:session';
/** Refresh this long before expiry, so a request never leaves with a dying token. */
const REFRESH_MARGIN_MS = 60_000;
/** PostgREST caps a response at 1000 rows by default; page under it. */
const PAGE = 500;
const WRITE_CHUNK = 200;

type WorkoutRow = {
  id: string;
  title: string;
  started_at: string;
  ended_at: string | null;
  notes: string;
  exercises: WorkoutDoc['exercises'];
  source: WorkoutDoc['source'];
  updated_at: string;
};

function toRow(w: WorkoutDoc): WorkoutRow {
  return {
    id: w.id,
    title: w.title,
    started_at: w.startedAt,
    ended_at: w.endedAt,
    notes: w.notes,
    exercises: w.exercises,
    source: w.source,
    updated_at: w.updatedAt,
  };
}

function fromRow(r: WorkoutRow): WorkoutDoc {
  return {
    id: r.id,
    title: r.title,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    notes: r.notes,
    exercises: r.exercises,
    source: r.source,
    updatedAt: r.updated_at,
  };
}

async function errorFrom(res: Response): Promise<BackendError> {
  let message = 'Request failed (' + res.status + ')';
  try {
    const body = (await res.json()) as Record<string, unknown>;
    const text = body.msg ?? body.error_description ?? body.message ?? body.error;
    if (typeof text === 'string' && text) message = text;
  } catch {
    /* not JSON: keep the status */
  }
  return new BackendError(message, res.status);
}

type Challenge = { challenge_id: string; options: Json };
type PasskeyRow = { id: string; friendly_name?: string; created_at: string; last_used_at?: string | null };

const toPasskey = (r: PasskeyRow): Passkey => ({
  id: r.id,
  name: r.friendly_name || 'Passkey',
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at ?? null,
});

/** The server's passkey error codes, said the way a person would want to read them. */
const PASSKEY_ERRORS: Record<string, string> = {
  passkey_disabled: 'Passkeys are not switched on for this server.',
  webauthn_credential_not_found:
    'That passkey does not belong to a StrongLog account. Sign in with your password, then add a passkey under Profile.',
  webauthn_credential_exists: 'This device already has a passkey for this account.',
  too_many_passkeys: 'This account has the maximum number of passkeys. Remove one first.',
  webauthn_challenge_expired: 'That took too long. Try again.',
  webauthn_challenge_not_found: 'That took too long. Try again.',
  webauthn_verification_failed: 'The passkey could not be verified. Try again, or sign in with your password.',
};

export class SupabaseBackend implements Backend {
  readonly mode = 'supabase' as const;
  private session: Session | null = null;
  private refreshing: Promise<void> | null = null;
  private listeners = new Set<(user: User | null) => void>();

  constructor(
    private readonly url: string,
    private readonly key: string,
    private readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage,
    private readonly now: () => number = Date.now,
    private readonly authenticator: Authenticator = browserAuthenticator,
  ) {
    this.url = url.replace(/\/+$/, '');
    try {
      const raw = this.storage.getItem(SESSION_KEY);
      if (raw) this.session = JSON.parse(raw) as Session;
    } catch {
      this.session = null;
    }
  }

  // --- session ---------------------------------------------------------------

  currentUser(): User | null {
    return this.session?.user ?? null;
  }

  onAuthChange(listener: (user: User | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setSession(session: Session | null): void {
    this.session = session;
    if (session) this.storage.setItem(SESSION_KEY, JSON.stringify(session));
    else this.storage.removeItem(SESSION_KEY);
    for (const l of this.listeners) l(session?.user ?? null);
  }

  private adopt(t: TokenResponse): boolean {
    if (!t.access_token || !t.refresh_token || !t.user) return false;
    this.setSession({
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: this.now() + (t.expires_in ?? 3600) * 1000,
      user: { id: t.user.id, email: t.user.email ?? '' },
    });
    return true;
  }

  private async auth(path: string, body: unknown, bearer?: string): Promise<Response> {
    return fetch(this.url + '/auth/v1/' + path, {
      method: 'POST',
      headers: {
        apikey: this.key,
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  async signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }> {
    const back = encodeURIComponent(location.origin + location.pathname);
    const res = await this.auth('signup?redirect_to=' + back, { email, password });
    if (!res.ok) throw await errorFrom(res);
    // With email confirmation on, the answer is the bare user and no tokens.
    return { needsConfirmation: !this.adopt((await res.json()) as TokenResponse) };
  }

  async signIn(email: string, password: string): Promise<void> {
    const res = await this.auth('token?grant_type=password', { email, password });
    if (!res.ok) throw await errorFrom(res);
    if (!this.adopt((await res.json()) as TokenResponse)) throw new BackendError('Sign-in returned no session.');
  }

  async signOut(): Promise<void> {
    const token = this.session?.accessToken;
    this.setSession(null);
    // Best effort: the local session is gone either way.
    if (token) await this.auth('logout', {}, token).catch(() => undefined);
  }

  /**
   * The email-confirmation link lands back here with the session in the URL
   * fragment.
   *
   * A link is just a URL, so anyone can make one that carries the session of
   * their own account and send it to somebody else. Opened by a person who is
   * signed in, it would swap their account for the sender's without a word,
   * and whatever they logged next would land in the sender's account. So a
   * link for a different account than the one signed in is ignored and
   * reported as `other-account`; switching accounts takes a sign-out first.
   */
  async completeRedirect(hash: string): Promise<'none' | 'signed-in' | 'recovery' | 'other-account'> {
    if (!hash.includes('access_token=')) return 'none';
    const p = new URLSearchParams(hash.replace(/^#/, ''));
    const accessToken = p.get('access_token');
    const refreshToken = p.get('refresh_token');
    if (!accessToken || !refreshToken) return 'none';
    const res = await fetch(this.url + '/auth/v1/user', {
      headers: { apikey: this.key, Authorization: 'Bearer ' + accessToken },
    });
    if (!res.ok) return 'none';
    const user = (await res.json()) as { id: string; email?: string };
    if (this.session && this.session.user.id !== user.id) return 'other-account';
    const adopted = this.adopt({
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: Number(p.get('expires_in') ?? 3600),
      user,
    });
    if (!adopted) return 'none';
    return p.get('type') === 'recovery' ? 'recovery' : 'signed-in';
  }

  // --- passkeys --------------------------------------------------------------
  //
  // Both ceremonies are the same three steps: ask the server for a challenge,
  // have the device answer it (this is the Face ID prompt), send the answer
  // back. The challenge is single-use and expires, and the answer is a
  // signature only this device's key can make, bound to this site's address --
  // so there is nothing here that could be replayed or phished.

  passkeysSupported(): boolean {
    return this.authenticator.supported();
  }

  private async passkey(method: string, path: string, body?: unknown, bearer?: string): Promise<Response> {
    const res = await fetch(this.url + '/auth/v1/passkeys' + path, {
      method,
      headers: {
        apikey: this.key,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (res.ok) return res;
    let code = '';
    try {
      code = String(((await res.clone().json()) as { error_code?: unknown }).error_code ?? '');
    } catch {
      code = '';
    }
    const known = PASSKEY_ERRORS[code];
    throw known ? new BackendError(known, res.status) : await errorFrom(res);
  }

  async signInWithPasskey(): Promise<void> {
    const start = (await (await this.passkey('POST', '/authentication/options', {})).json()) as Challenge;
    const credential = await this.authenticator.get(start.options);
    const res = await this.passkey('POST', '/authentication/verify', { challenge_id: start.challenge_id, credential });
    if (!this.adopt((await res.json()) as TokenResponse)) throw new BackendError('Sign-in returned no session.');
  }

  async addPasskey(): Promise<Passkey> {
    const token = await this.freshToken();
    const start = (await (await this.passkey('POST', '/registration/options', {}, token)).json()) as Challenge;
    const credential = await this.authenticator.create(start.options);
    const res = await this.passkey('POST', '/registration/verify', { challenge_id: start.challenge_id, credential }, token);
    return toPasskey((await res.json()) as PasskeyRow);
  }

  async listPasskeys(): Promise<Passkey[]> {
    const res = await this.passkey('GET', '', undefined, await this.freshToken());
    const rows = ((await res.json()) as PasskeyRow[] | null) ?? [];
    return rows.map(toPasskey).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async removePasskey(id: string): Promise<void> {
    await this.passkey('DELETE', '/' + encodeURIComponent(id), undefined, await this.freshToken());
  }

  async requestPasswordReset(email: string): Promise<void> {
    const back = encodeURIComponent(location.origin + location.pathname);
    const res = await this.auth('recover?redirect_to=' + back, { email });
    if (!res.ok) throw await errorFrom(res);
  }

  async updatePassword(password: string): Promise<void> {
    const token = await this.freshToken();
    const res = await fetch(this.url + '/auth/v1/user', {
      method: 'PUT',
      headers: { apikey: this.key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) throw await errorFrom(res);
  }

  /**
   * The browser key cannot delete an account directly. `delete_account()` is a
   * database function (see schema.sql) that removes the caller's own user row;
   * every table hangs off that row with ON DELETE CASCADE, so the data goes too.
   */
  async deleteAccount(): Promise<void> {
    await this.rest('POST', 'rpc/delete_account', {});
    this.setSession(null);
  }

  /**
   * Every row the user owns, table by table. Row-level security already limits
   * a delete to the caller's rows; the explicit filter is there because
   * Supabase refuses a DELETE without one, and so the request says what it does.
   * Not one transaction: if a request fails part-way, running it again finishes
   * the job, since deleting what is already gone is not an error.
   */
  async deleteAllData(): Promise<void> {
    const id = this.session?.user.id;
    if (!id) throw new BackendError('You are signed out.', 401);
    const me = encodeURIComponent(id);
    for (const table of ['workouts', 'routines', 'exercises', 'bodyweight']) {
      await this.rest('DELETE', table + '?user_id=eq.' + me);
    }
    await this.rest('DELETE', 'profiles?id=eq.' + me);
  }

  private async freshToken(): Promise<string> {
    if (!this.session) throw new BackendError('You are signed out.', 401);
    if (this.session.expiresAt - this.now() > REFRESH_MARGIN_MS) return this.session.accessToken;
    this.refreshing ??= (async () => {
      try {
        const res = await this.auth('token?grant_type=refresh_token', {
          refresh_token: this.session?.refreshToken,
        });
        if (!res.ok) {
          // 4xx means the refresh token itself is dead: that is a sign-out.
          if (res.status >= 400 && res.status < 500) this.setSession(null);
          throw await errorFrom(res);
        }
        if (!this.adopt((await res.json()) as TokenResponse)) throw new BackendError('Session refresh failed.');
      } finally {
        this.refreshing = null;
      }
    })();
    await this.refreshing;
    if (!this.session) throw new BackendError('You are signed out.', 401);
    return this.session.accessToken;
  }

  // --- rows ------------------------------------------------------------------

  private async rest(method: string, path: string, body?: unknown, prefer?: string, keepalive = false): Promise<Response> {
    const token = await this.freshToken();
    const res = await fetch(this.url + '/rest/v1/' + path, {
      method,
      keepalive,
      headers: {
        apikey: this.key,
        Authorization: 'Bearer ' + token,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(prefer ? { Prefer: prefer } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!res.ok) throw await errorFrom(res);
    return res;
  }

  private async upsert(table: string, conflict: string, rows: unknown[]): Promise<void> {
    for (let i = 0; i < rows.length; i += WRITE_CHUNK) {
      await this.rest(
        'POST',
        table + '?on_conflict=' + conflict,
        rows.slice(i, i + WRITE_CHUNK),
        'resolution=merge-duplicates,return=minimal',
      );
    }
  }

  async getProfile(): Promise<Profile> {
    const res = await this.rest('GET', 'profiles?select=display_name,unit,rest_seconds&limit=1');
    const row = ((await res.json()) as Array<{ display_name: string; unit: Profile['unit']; rest_seconds: number }>)[0];
    return row ? { displayName: row.display_name, unit: row.unit, restSeconds: row.rest_seconds } : DEFAULT_PROFILE;
  }

  async saveProfile(profile: Profile): Promise<void> {
    const id = this.session?.user.id;
    if (!id) throw new BackendError('You are signed out.', 401);
    await this.upsert('profiles', 'id', [
      {
        id,
        display_name: profile.displayName,
        unit: profile.unit,
        rest_seconds: profile.restSeconds,
        updated_at: new Date(this.now()).toISOString(),
      },
    ]);
  }

  async restAlertKey(): Promise<string> {
    let res: Response;
    try {
      res = await fetch(this.url + '/functions/v1/rest-alert', { headers: { apikey: this.key } });
    } catch {
      // A function that is not there answers without the headers a browser insists on, which looks like no network.
      throw new BackendError('The notification service could not be reached. Check your connection, and that the rest-alert function is deployed.');
    }
    if (!res.ok) throw await errorFrom(res);
    return ((await res.json()) as { publicKey: string }).publicKey;
  }

  /** `keepalive`: ticking a set and locking the phone at once must not cut the request off. */
  async setRestAlert(alert: RestAlert | null): Promise<void> {
    const id = this.session?.user.id;
    if (!id) throw new BackendError('You are signed out.', 401);
    try {
      if (alert === null) {
        await this.rest('DELETE', 'rest_alerts?user_id=eq.' + encodeURIComponent(id), undefined, undefined, true);
        return;
      }
      await this.rest(
        'POST',
        'rest_alerts?on_conflict=user_id',
        [{ user_id: id, endpoint: alert.endpoint, ends_at: new Date(alert.endsAt).toISOString(), claimed_at: null }],
        'resolution=merge-duplicates,return=minimal',
        true,
      );
    } catch (err) {
      if (err instanceof BackendError && err.status === 404) {
        throw new BackendError('Notifications need the latest database schema: run supabase/schema.sql again.', 404);
      }
      throw err;
    }
  }

  async listWorkouts(): Promise<WorkoutDoc[]> {
    const out: WorkoutDoc[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const res = await this.rest(
        'GET',
        'workouts?select=id,title,started_at,ended_at,notes,exercises,source,updated_at' +
          '&order=started_at.asc,id.asc&limit=' + PAGE + '&offset=' + offset,
      );
      const rows = (await res.json()) as WorkoutRow[];
      for (const r of rows) out.push(fromRow(r));
      if (rows.length < PAGE) return out;
    }
  }

  async saveWorkouts(workouts: WorkoutDoc[]): Promise<void> {
    await this.upsert('workouts', 'id', workouts.map(toRow));
  }

  async deleteWorkout(id: string): Promise<void> {
    await this.rest('DELETE', 'workouts?id=eq.' + encodeURIComponent(id));
  }

  async listExercises(): Promise<CustomExercise[]> {
    const res = await this.rest('GET', 'exercises?select=name,equipment,primary_muscle&order=name.asc');
    const rows = (await res.json()) as Array<{ name: string; equipment: string; primary_muscle: string }>;
    return rows.map((r) => ({
      name: r.name,
      equipment: r.equipment as CustomExercise['equipment'],
      primaryMuscle: r.primary_muscle as CustomExercise['primaryMuscle'],
    }));
  }

  async saveExercises(exercises: CustomExercise[]): Promise<void> {
    await this.upsert(
      'exercises',
      'user_id,name',
      exercises.map((e) => ({ name: e.name, equipment: e.equipment, primary_muscle: e.primaryMuscle })),
    );
  }

  async deleteExercise(name: string): Promise<void> {
    await this.rest('DELETE', 'exercises?name=eq.' + encodeURIComponent(name));
  }

  async listRoutines(): Promise<Routine[]> {
    // `*`, not a column list: a database whose schema predates `folder` still
    // answers, and the routine simply has no folder.
    const res = await this.rest('GET', 'routines?select=*&order=name.asc');
    const rows = (await res.json()) as Array<{
      id: string;
      name: string;
      folder?: string;
      exercises: Routine['exercises'];
      updated_at: string;
    }>;
    return rows.map((r) => ({ id: r.id, name: r.name, folder: r.folder ?? '', exercises: r.exercises, updatedAt: r.updated_at }));
  }

  async saveRoutine(routine: Routine): Promise<void> {
    const row = { id: routine.id, name: routine.name, exercises: routine.exercises, updated_at: routine.updatedAt };
    const folder = routine.folder ?? '';
    try {
      await this.upsert('routines', 'id', [{ ...row, folder }]);
    } catch (err) {
      // The schema has not been run since folders were added. A routine without
      // a folder loses nothing by being saved the old way; one with a folder
      // must not have it dropped silently.
      const missing = err instanceof BackendError && err.status === 400 && err.message.includes('folder');
      if (!missing) throw err;
      if (folder !== '') throw new BackendError('Folders need the latest database schema: run supabase/schema.sql again.', 400);
      await this.upsert('routines', 'id', [row]);
    }
  }

  async deleteRoutine(id: string): Promise<void> {
    await this.rest('DELETE', 'routines?id=eq.' + encodeURIComponent(id));
  }

  async listBodyweight(): Promise<BodyweightEntry[]> {
    const out: BodyweightEntry[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const res = await this.rest('GET', 'bodyweight?select=date,kg&order=date.asc&limit=' + PAGE + '&offset=' + offset);
      const rows = (await res.json()) as Array<{ date: string; kg: number }>;
      for (const r of rows) out.push({ date: r.date, kg: Number(r.kg) });
      if (rows.length < PAGE) return out;
    }
  }

  async saveBodyweight(entries: BodyweightEntry[]): Promise<void> {
    await this.upsert('bodyweight', 'user_id,date', entries);
  }

  async deleteBodyweight(date: string): Promise<void> {
    await this.rest('DELETE', 'bodyweight?date=eq.' + encodeURIComponent(date));
  }

  async deleteAllBodyweight(): Promise<void> {
    const id = this.session?.user.id;
    if (!id) throw new BackendError('You are signed out.', 401);
    await this.rest('DELETE', 'bodyweight?user_id=eq.' + encodeURIComponent(id));
  }
}
