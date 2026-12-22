/**
 * The browser half of a passkey: turning the server's JSON into what
 * `navigator.credentials` wants, running the ceremony (this is where Face ID,
 * the fingerprint reader or the device PIN appears), and turning the answer
 * back into JSON.
 *
 * The server speaks WebAuthn's JSON form, in which every binary field is
 * base64url text; the browser API wants ArrayBuffers. Newer browsers can
 * convert by themselves (`parseCreationOptionsFromJSON`, `toJSON`), but not all
 * that support passkeys do, so the conversion is done here, the same way
 * everywhere, and is plain data in and out so it can be tested without a
 * browser.
 */

export type Json = Record<string, unknown>;

/** What the backend needs from a device. Swapped for a fake in tests. */
export interface Authenticator {
  supported(): boolean;
  /** Create a new passkey. Takes and returns WebAuthn JSON. */
  create(options: Json): Promise<Json>;
  /** Prove possession of an existing passkey. Takes and returns WebAuthn JSON. */
  get(options: Json): Promise<Json>;
}

/** The user closed the prompt, or it timed out. Not an error worth showing in red. */
export class PasskeyCancelled extends Error {
  constructor() {
    super('Cancelled.');
    this.name = 'PasskeyCancelled';
  }
}

export function fromBase64Url(text: string): ArrayBuffer {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export function toBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

type Descriptor = { id: string } & Json;
const descriptors = (list: unknown) =>
  Array.isArray(list) ? (list as Descriptor[]).map((d) => ({ ...d, id: fromBase64Url(d.id) })) : undefined;

/** Server JSON -> the argument of `navigator.credentials.create({ publicKey })`. */
export function creationOptions(json: Json): Json {
  const user = json.user as { id: string } & Json;
  return {
    ...json,
    challenge: fromBase64Url(json.challenge as string),
    user: { ...user, id: fromBase64Url(user.id) },
    ...(json.excludeCredentials ? { excludeCredentials: descriptors(json.excludeCredentials) } : {}),
  };
}

/** Server JSON -> the argument of `navigator.credentials.get({ publicKey })`. */
export function requestOptions(json: Json): Json {
  return {
    ...json,
    challenge: fromBase64Url(json.challenge as string),
    ...(json.allowCredentials ? { allowCredentials: descriptors(json.allowCredentials) } : {}),
  };
}

/** What the device answered -> the JSON the server verifies. Works for both ceremonies. */
export function credentialToJson(credential: {
  id: string;
  rawId: ArrayBuffer;
  type: string;
  authenticatorAttachment?: string | null;
  response: Record<string, unknown> & { getTransports?: () => string[] };
  getClientExtensionResults?: () => unknown;
}): Json {
  const r = credential.response;
  const response: Json = {};
  for (const key of ['clientDataJSON', 'attestationObject', 'authenticatorData', 'signature', 'userHandle']) {
    const value = r[key];
    if (value instanceof ArrayBuffer) response[key] = toBase64Url(value);
  }
  if (typeof r.getTransports === 'function') response.transports = r.getTransports();
  return {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: credential.type,
    ...(credential.authenticatorAttachment ? { authenticatorAttachment: credential.authenticatorAttachment } : {}),
    clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
    response,
  };
}

async function ceremony(run: () => Promise<Credential | null>): Promise<Json> {
  let credential: Credential | null;
  try {
    credential = await run();
  } catch (err) {
    // NotAllowedError is what every browser reports for "the user said no" and
    // for a timeout; AbortError when the page itself gave up.
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'AbortError') throw new PasskeyCancelled();
    if (name === 'InvalidStateError') throw new Error('This device already has a passkey for this account.');
    // The passkey belongs to one address (the server's "relying party ID") and
    // the browser refuses to use it anywhere else -- which is the phishing
    // protection, and also what a development server on localhost runs into.
    if (name === 'SecurityError') throw new Error('Passkeys only work on the address this server is set up for.');
    throw err;
  }
  if (!credential) throw new PasskeyCancelled();
  return credentialToJson(credential as unknown as Parameters<typeof credentialToJson>[0]);
}

/** The real device. */
export const browserAuthenticator: Authenticator = {
  supported: () =>
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.create === 'function',
  create: (options) =>
    ceremony(() => navigator.credentials.create({ publicKey: creationOptions(options) as unknown as PublicKeyCredentialCreationOptions })),
  get: (options) =>
    ceremony(() => navigator.credentials.get({ publicKey: requestOptions(options) as unknown as PublicKeyCredentialRequestOptions })),
};
