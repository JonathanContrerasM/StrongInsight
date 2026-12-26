import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latestOnly } from '../lib/push';
import { fromBase64Url } from '../lib/webauthn';
import { SupabaseBackend } from './supabase';

/**
 * The Edge Function, run here against a stand-in for its database and Apple's
 * push service. What is pinned: only the database can make it send, a skipped or
 * moved rest is never announced, and the signature is one Apple can verify.
 */

type Row = { user_id: string; endpoint: string; ends_at: string };
const APPLE = 'https://web.push.apple.com/device-1';
const world = {
  config: {} as Record<string, unknown>,
  alerts: [] as Row[],
  sent: [] as Array<{ url: string; headers: Record<string, string>; body: unknown }>,
};
let handler: (req: Request) => Promise<Response>;

beforeEach(async () => {
  vi.resetModules();
  world.config = { id: 1, secret: 's3cret', url: null, public_key: null, private_key: null, tokens: {} };
  world.alerts = [];
  world.sent = [];
  vi.stubGlobal('Deno', {
    env: { get: (n: string) => ({ SUPABASE_URL: 'https://p.supabase.co', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' })[n] },
    serve: (h: typeof handler) => (handler = h),
  });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const headers = init.headers as Record<string, string>;
    if (u.origin !== 'https://p.supabase.co') {
      world.sent.push({ url, headers, body: init.body });
      return new Response('', { status: 201 });
    }
    expect(headers.apikey).toBe('sb_secret_x');
    expect(headers.Authorization).toBeUndefined();
    if (u.pathname.endsWith('/push_config')) {
      if (init.method === 'PATCH') {
        if (u.searchParams.get('public_key') === 'is.null' && world.config.public_key) return Response.json([]);
        Object.assign(world.config, JSON.parse(init.body as string));
      }
      return Response.json([structuredClone(world.config)]);
    }
    const hit = (r: Row) => 'eq.' + r.user_id === u.searchParams.get('user_id') && 'eq.' + r.ends_at === u.searchParams.get('ends_at');
    const taken = world.alerts.filter(hit);
    world.alerts = world.alerts.filter((r) => !hit(r));
    return Response.json(taken);
  });
  await import('../../supabase/functions/rest-alert/index');
});
afterEach(() => vi.unstubAllGlobals());

const URL_ = 'https://p.supabase.co/functions/v1/rest-alert';
const key = async () => ((await (await handler(new Request(URL_))).json()) as { publicKey: string }).publicKey;
const post = (alerts: unknown, secret = 's3cret') =>
  handler(new Request(URL_, { method: 'POST', headers: { 'x-alert-secret': secret }, body: JSON.stringify({ alerts }) }));
const ago = (ms: number) => new Date(Date.now() - ms).toISOString().replace('Z', '+00:00');

describe('the rest-alert function', () => {
  it('makes its keys once and tells the database where it lives', async () => {
    const first = await key();
    expect(fromBase64Url(first).byteLength).toBe(65);
    expect(await key()).toBe(first);
    expect(world.config.url).toBe(URL_);
  });

  it('sends an empty, correctly signed notification and removes the row', async () => {
    const publicKey = await key();
    const ends_at = ago(2000);
    world.alerts = [{ user_id: 'u1', endpoint: APPLE, ends_at }];
    expect((await post([{ user_id: 'u1', ends_at }])).status).toBe(202);
    expect(world.alerts).toEqual([]);
    expect(world.sent).toHaveLength(1);
    expect(world.sent[0]).toMatchObject({ url: APPLE, body: undefined });
    const [, token = '', k] = /^vapid t=(.+), k=(.+)$/.exec(world.sent[0]?.headers.Authorization ?? '') ?? [];
    expect(k).toBe(publicKey);
    const [head, claims = '', signature = ''] = token.split('.');
    const verifier = await crypto.subtle.importKey('raw', fromBase64Url(publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const signed = new TextEncoder().encode(head + '.' + claims);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifier, fromBase64Url(signature), signed)).toBe(true);
    const c = JSON.parse(atob(claims)) as { aud: string; sub: string; exp: number };
    expect([c.aud, c.sub]).toEqual(['https://web.push.apple.com', 'https://p.supabase.co']);
    expect(c.exp * 1000 - Date.now()).toBeLessThan(24 * 3600_000);
    // The next one reuses the token.
    world.alerts = [{ user_id: 'u1', endpoint: APPLE, ends_at }];
    await post([{ user_id: 'u1', ends_at }]);
    expect(world.sent[1]?.headers.Authorization).toBe(world.sent[0]?.headers.Authorization);
  });

  it('stays silent for a rest that was skipped, moved or is long over', async () => {
    await key();
    const ends_at = ago(2000);
    await post([{ user_id: 'u1', ends_at }]);
    world.alerts = [{ user_id: 'u1', endpoint: APPLE, ends_at: ago(-60_000) }];
    await post([{ user_id: 'u1', ends_at }]);
    expect(world.alerts).toHaveLength(1);
    const old = ago(120_000);
    world.alerts = [{ user_id: 'u1', endpoint: APPLE, ends_at: old }];
    await post([{ user_id: 'u1', ends_at: old }]);
    expect(world.sent).toEqual([]);
  });

  it('refuses callers without the secret, and addresses that are no push service', async () => {
    await key();
    const ends_at = ago(2000);
    world.alerts = [{ user_id: 'u1', endpoint: 'https://web.push.apple.com.evil.example/x', ends_at }];
    expect((await post([{ user_id: 'u1', ends_at }], 'wrong')).status).toBe(401);
    expect(world.alerts).toHaveLength(1);
    await post([{ user_id: 'u1', ends_at }]);
    expect(world.sent).toEqual([]);
  });
});

describe('telling the server about a rest', () => {
  const session = JSON.stringify({ accessToken: 'a', refreshToken: 'r', expiresAt: 1e15, user: { id: 'u1', email: '' } });
  const storage = { getItem: () => session, setItem: () => undefined, removeItem: () => undefined };
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const answer = (status: number) => {
    calls.length = 0;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(status === 200 ? '[]' : '{"message":"no table"}', { status });
    });
    return new SupabaseBackend('https://p.supabase.co', 'pub', storage);
  };

  it('replaces the one row, unclaimed, and deletes it when the rest is off', async () => {
    const b = answer(200);
    await b.setRestAlert({ endpoint: APPLE, endsAt: 0 });
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual([
      { user_id: 'u1', endpoint: APPLE, ends_at: '1970-01-01T00:00:00.000Z', claimed_at: null },
    ]);
    expect(calls[0]?.init.keepalive).toBe(true);
    await b.setRestAlert(null);
    expect([calls[1]?.init.method, calls[1]?.url]).toEqual(['DELETE', 'https://p.supabase.co/rest/v1/rest_alerts?user_id=eq.u1']);
  });

  it('says what to do when the table is missing', async () => {
    await expect(answer(404).setRestAlert(null)).rejects.toThrow('schema.sql');
  });

  it('sends only the newest of several quick changes, in order', async () => {
    const seen: number[] = [];
    const push = latestOnly(async (n: number) => {
      seen.push(n);
      await new Promise((r) => setTimeout(r, 5));
      if (n === 1) throw new Error('offline');
    });
    [1, 2, 3].forEach(push);
    await new Promise((r) => setTimeout(r, 30));
    expect(seen).toEqual([1, 3]);
  });
});
