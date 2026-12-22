import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkoutDoc } from '../model';
import { SupabaseBackend } from './supabase';

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

function harness(responses: Array<{ status?: number; json: unknown }>) {
  const calls: Call[] = [];
  vi.stubGlobal('location', { origin: 'https://log.example', pathname: '/' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({
        url,
        method: init.method ?? 'GET',
        headers: (init.headers ?? {}) as Record<string, string>,
        body: init.body ? JSON.parse(init.body as string) : undefined,
      });
      const r = responses.shift() ?? { json: [] };
      return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
    }),
  );
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  let clock = 1_000_000;
  const make = () => new SupabaseBackend('https://p.supabase.co/', 'sb_publishable_x', storage, () => clock);
  return { calls, storage, make, advance: (ms: number) => (clock += ms) };
}

const session = (n: number) => ({
  access_token: 'access-' + n, refresh_token: 'refresh-' + n, expires_in: 3600, user: { id: 'u1', email: 'a@b.c' },
});
const workout: WorkoutDoc = {
  id: 'w1', title: 'A', startedAt: '2026-01-01T10:00:00.000Z', endedAt: null, notes: '', exercises: [], source: 'logged',
  updatedAt: '2026-01-01T11:00:00.000Z',
};

afterEach(() => vi.unstubAllGlobals());

describe('SupabaseBackend', () => {
  it('signs in, remembers the session across reloads, and tells listeners', async () => {
    const h = harness([{ json: session(1) }]);
    const b = h.make();
    const seen: Array<string | null> = [];
    b.onAuthChange((u) => seen.push(u?.id ?? null));
    await b.signIn('a@b.c', 'secret1');
    expect(h.calls[0]).toMatchObject({
      url: 'https://p.supabase.co/auth/v1/token?grant_type=password',
      method: 'POST',
      body: { email: 'a@b.c', password: 'secret1' },
    });
    expect(h.calls[0]?.headers.apikey).toBe('sb_publishable_x');
    expect(b.currentUser()).toEqual({ id: 'u1', email: 'a@b.c' });
    expect(seen).toEqual(['u1']);
    expect(h.make().currentUser()?.id).toBe('u1');
  });

  it('reports a sign-up that still needs the email link, and surfaces server errors', async () => {
    const h = harness([{ json: { id: 'u1', email: 'a@b.c' } }, { status: 400, json: { msg: 'Invalid login credentials' } }]);
    const b = h.make();
    expect(await b.signUp('a@b.c', 'secret1')).toEqual({ needsConfirmation: true });
    expect(h.calls[0]?.url).toContain('redirect_to=' + encodeURIComponent('https://log.example/'));
    expect(b.currentUser()).toBeNull();
    await expect(b.signIn('a@b.c', 'nope')).rejects.toThrow('Invalid login credentials');
  });

  it('sends the user token with row requests and maps rows both ways', async () => {
    const h = harness([
      { json: session(1) },
      { json: [] },
      { json: [{ id: 'w1', title: 'A', started_at: workout.startedAt, ended_at: null, notes: '', exercises: [], source: 'logged', updated_at: workout.updatedAt }] },
    ]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    await b.saveWorkouts([workout]);
    expect(h.calls[1]).toMatchObject({ url: 'https://p.supabase.co/rest/v1/workouts?on_conflict=id', method: 'POST' });
    expect(h.calls[1]?.headers).toMatchObject({ Authorization: 'Bearer access-1', Prefer: 'resolution=merge-duplicates,return=minimal' });
    expect(h.calls[1]?.body).toEqual([expect.objectContaining({ id: 'w1', started_at: workout.startedAt })]);
    expect((h.calls[1]?.body as Array<Record<string, unknown>>)[0]).not.toHaveProperty('user_id');
    expect(await b.listWorkouts()).toEqual([workout]);
  });

  it('refreshes an expiring token once, even for requests fired together', async () => {
    const h = harness([{ json: session(1) }, { json: session(2) }, { json: [] }, { json: [] }]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    h.advance(3600_000 - 30_000);
    await Promise.all([b.listExercises(), b.listExercises()]);
    const refreshes = h.calls.filter((c) => c.url.includes('grant_type=refresh_token'));
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0]?.body).toEqual({ refresh_token: 'refresh-1' });
    expect(h.calls.slice(2).map((c) => c.headers.Authorization)).toEqual(['Bearer access-2', 'Bearer access-2']);
  });

  it('signs out when the refresh token is rejected, and refuses row requests when signed out', async () => {
    const h = harness([{ json: session(1) }, { status: 400, json: { error_description: 'Invalid Refresh Token' } }]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    h.advance(3600_000);
    await expect(b.listWorkouts()).rejects.toThrow('Invalid Refresh Token');
    expect(b.currentUser()).toBeNull();
    await expect(b.listWorkouts()).rejects.toThrow('signed out');
  });

  it('adopts the session an email-confirmation link carries in the URL fragment', async () => {
    const h = harness([{ json: { id: 'u9', email: 'n@b.c' } }]);
    const b = h.make();
    expect(await b.completeRedirect('#history')).toBe('none');
    expect(await b.completeRedirect('#access_token=AT&refresh_token=RT&expires_in=3600&type=signup')).toBe('signed-in');
    expect(h.calls[0]?.headers.Authorization).toBe('Bearer AT');
    expect(b.currentUser()).toEqual({ id: 'u9', email: 'n@b.c' });
  });

  it('ignores a link that carries a different account while someone is signed in', async () => {
    const h = harness([{ json: session(1) }, { json: { id: 'attacker', email: 'x@evil.test' } }, { json: { id: 'u1', email: 'a@b.c' } }]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    expect(await b.completeRedirect('#access_token=THEIRS&refresh_token=RT&expires_in=3600&type=signup')).toBe('other-account');
    expect(b.currentUser()).toEqual({ id: 'u1', email: 'a@b.c' });
    // A link for the account already signed in is fine: a password reset opened on the same device.
    expect(await b.completeRedirect('#access_token=MINE&refresh_token=RT&expires_in=3600&type=recovery')).toBe('recovery');
    expect(b.currentUser()?.id).toBe('u1');
  });

  it('resets a password: asks for the email, recognises the link, then sets the new one', async () => {
    const h = harness([{ json: {} }, { json: { id: 'u1', email: 'a@b.c' } }, { json: {} }]);
    const b = h.make();
    await b.requestPasswordReset('a@b.c');
    expect(h.calls[0]).toMatchObject({ method: 'POST', body: { email: 'a@b.c' } });
    expect(h.calls[0]?.url).toContain('/auth/v1/recover?redirect_to=');
    expect(await b.completeRedirect('#access_token=AT&refresh_token=RT&expires_in=3600&type=recovery')).toBe('recovery');
    await b.updatePassword('new-secret');
    expect(h.calls[2]).toMatchObject({ url: 'https://p.supabase.co/auth/v1/user', method: 'PUT', body: { password: 'new-secret' } });
    expect(h.calls[2]?.headers.Authorization).toBe('Bearer AT');
  });

  it('deletes the account through the database function and signs out', async () => {
    const h = harness([{ json: session(1) }, { json: null }]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    await b.deleteAccount();
    expect(h.calls[1]).toMatchObject({ url: 'https://p.supabase.co/rest/v1/rpc/delete_account', method: 'POST' });
    expect(b.currentUser()).toBeNull();
  });

  it('keeps the account when the deletion is refused', async () => {
    const h = harness([{ json: session(1) }, { status: 404, json: { message: 'Could not find the function public.delete_account' } }]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    await expect(b.deleteAccount()).rejects.toThrow('delete_account');
    expect(b.currentUser()?.id).toBe('u1');
  });

  it('deletes every row the user owns, table by table, and keeps the account signed in', async () => {
    const h = harness([{ json: session(1) }]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    await b.deleteAllData();
    expect(h.calls.slice(1).map((c) => c.method + ' ' + c.url)).toEqual([
      'DELETE https://p.supabase.co/rest/v1/workouts?user_id=eq.u1',
      'DELETE https://p.supabase.co/rest/v1/routines?user_id=eq.u1',
      'DELETE https://p.supabase.co/rest/v1/exercises?user_id=eq.u1',
      'DELETE https://p.supabase.co/rest/v1/bodyweight?user_id=eq.u1',
      'DELETE https://p.supabase.co/rest/v1/profiles?id=eq.u1',
    ]);
    expect(h.calls[1]?.headers.Authorization).toBe('Bearer access-1');
    expect(b.currentUser()?.id).toBe('u1');
  });

  it('deletes every weigh-in and nothing else', async () => {
    const h = harness([{ json: session(1) }]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    await b.deleteAllBodyweight();
    expect(h.calls.slice(1).map((c) => c.method + ' ' + c.url)).toEqual([
      'DELETE https://p.supabase.co/rest/v1/bodyweight?user_id=eq.u1',
    ]);
  });

  it('stops at the first refused delete and reports it', async () => {
    const h = harness([{ json: session(1) }, { json: null }, { status: 500, json: { message: 'boom' } }]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    await expect(b.deleteAllData()).rejects.toThrow('boom');
    expect(h.calls).toHaveLength(3);
    await expect(h.make().deleteAllData()).resolves.toBeUndefined();
  });

  it('saves a routine on a database that predates folders, but never drops a folder silently', async () => {
    const missing = { status: 400, json: { message: "Could not find the 'folder' column of 'routines' in the schema cache" } };
    const h = harness([{ json: session(1) }, missing, { json: null }, missing]);
    const b = h.make();
    await b.signIn('a@b.c', 'secret1');
    const routine = { id: 'r1', name: 'Push', exercises: [], updatedAt: '2026-01-01T00:00:00.000Z' };
    await b.saveRoutine(routine);
    expect(h.calls[2]?.body).toEqual([{ id: 'r1', name: 'Push', exercises: [], updated_at: '2026-01-01T00:00:00.000Z' }]);
    await expect(b.saveRoutine({ ...routine, folder: 'Upper' })).rejects.toThrow('schema.sql');
  });
});
