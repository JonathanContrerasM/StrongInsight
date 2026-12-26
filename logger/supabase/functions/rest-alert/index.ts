/**
 * rest-alert: the "Rest over" notification for a phone that is locked or
 * showing another app. A Supabase Edge Function, in one file with no imports so
 * it can be pasted into the dashboard's editor.
 *
 *   GET    the public key a browser needs to subscribe. On the first call ever
 *          it creates the key pair and notes its own address for the database.
 *   POST   from the database only (schema.sql, send_due_rest_alerts): the rests
 *          about to end. Waits for each one's moment, then notifies.
 *
 * Deploy it with "Verify JWT" OFF. The GET returns nothing secret, and the POST
 * checks a secret of its own that only the database and this function can read.
 *
 * The notification has no content at all: Apple or Google learns that this app
 * notified this device, and nothing about the training. The words shown are in
 * public/sw.js.
 */

type Config = {
  secret: string;
  url: string | null;
  public_key: string | null;
  private_key: JsonWebKey | null;
  tokens: Record<string, { token: string; exp: number }>;
};
type Alert = { user_id: string; ends_at: string };

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Promise<Response>): void;
};
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined;

const NAME = 'rest-alert';
/** With the app open on screen it beeps by itself and withdraws the alert; this is the time it has to do so. */
const GRACE_MS = 1500;
/** Later than this, the next set has long begun. */
const STALE_MS = 60_000;
/** The push services of the browsers there are. The address comes from a client, so nothing else is ever contacted. */
const PUSH_HOST =
  /^https:\/\/([a-z0-9-]+\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const base = () => (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');

/** The project's own server key. New-style keys go in `apikey` alone; the older JWT also as the bearer. */
function keyHeaders(): Record<string, string> {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    const key = keys.default ?? Object.values(keys)[0];
    if (key) return { apikey: key };
  } catch {
    /* fall through to the older key */
  }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  return { apikey: legacy, Authorization: 'Bearer ' + legacy };
}

async function rows<T>(method: string, path: string, body?: unknown): Promise<T[]> {
  const res = await fetch(base() + '/rest/v1/' + path, {
    method,
    headers: { ...keyHeaders(), 'Content-Type': 'application/json', Prefer: 'return=representation' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(method + ' ' + path.split('?')[0] + ': ' + res.status + ' ' + (await res.text()));
  return (await res.json()) as T[];
}

function base64url(data: ArrayBuffer | string): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function readConfig(): Promise<Config> {
  const config = (await rows<Config>('GET', 'push_config?id=eq.1&select=*'))[0];
  if (!config) throw new Error('push_config is empty: run schema.sql again');
  return config;
}

async function ensureKeys(): Promise<Config> {
  const config = await readConfig();
  if (config.public_key) return config;
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  // Only while there are none: of two first calls at once, one wins and both read its keys.
  await rows('PATCH', 'push_config?id=eq.1&public_key=is.null', {
    public_key: base64url(await crypto.subtle.exportKey('raw', pair.publicKey)),
    private_key: await crypto.subtle.exportKey('jwk', pair.privateKey),
    url: base() + '/functions/v1/' + NAME,
  });
  return readConfig();
}

/** Who is sending, signed (VAPID, RFC 8292). Kept for hours: Apple asks for a new one at most hourly. */
async function senderToken(config: Config, audience: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const kept = config.tokens[audience];
  if (kept && kept.exp - now > 3600) return kept.token;
  const exp = now + 12 * 3600;
  const unsigned =
    base64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + base64url(JSON.stringify({ aud: audience, exp, sub: base() }));
  const key = await crypto.subtle.importKey('jwk', config.private_key as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  const token = unsigned + '.' + base64url(signature);
  config.tokens = { ...config.tokens, [audience]: { token, exp } };
  await rows('PATCH', 'push_config?id=eq.1', { tokens: config.tokens });
  return token;
}

async function deliver(config: Config, alert: Alert): Promise<void> {
  const due = new Date(alert.ends_at).getTime() + GRACE_MS;
  await new Promise((r) => setTimeout(r, Math.max(0, due - Date.now())));
  // Taking the row is what entitles us to send. A rest that was skipped has no
  // row, one that was moved has another end time, and nothing is sent twice.
  const [row] = await rows<{ endpoint: string }>(
    'DELETE',
    'rest_alerts?user_id=eq.' + encodeURIComponent(alert.user_id) + '&ends_at=eq.' + encodeURIComponent(alert.ends_at),
  );
  if (!row || Date.now() - due > STALE_MS || !PUSH_HOST.test(row.endpoint)) return;
  const token = await senderToken(config, new URL(row.endpoint).origin);
  const res = await fetch(row.endpoint, {
    method: 'POST',
    headers: { Authorization: 'vapid t=' + token + ', k=' + config.public_key, TTL: '60', Urgency: 'high' },
  });
  if (!res.ok) throw new Error('push service: ' + res.status + ' ' + (await res.text()));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  try {
    if (req.method === 'GET') return json({ publicKey: (await ensureKeys()).public_key });
    if (req.method !== 'POST') return json({ error: 'Not allowed' }, 405);
    const config = await readConfig();
    if (req.headers.get('x-alert-secret') !== config.secret) return json({ error: 'Not allowed' }, 401);
    const { alerts } = (await req.json()) as { alerts: Alert[] };
    const work = Promise.allSettled(alerts.map((a) => deliver(config, a))).then((results) => {
      for (const r of results) if (r.status === 'rejected') console.error(String(r.reason));
    });
    // Answer now, work on: the database does not wait for a rest to end.
    if (typeof EdgeRuntime === 'undefined') await work;
    else EdgeRuntime.waitUntil(work);
    return json({ accepted: alerts.length }, 202);
  } catch (err) {
    console.error(String(err));
    return json({ error: 'The notification service failed. See the function logs.' }, 500);
  }
});
