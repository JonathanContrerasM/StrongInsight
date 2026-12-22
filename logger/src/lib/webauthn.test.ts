import { describe, expect, it } from 'vitest';
import { creationOptions, credentialToJson, fromBase64Url, requestOptions, toBase64Url } from './webauthn';

const bytes = (...n: number[]) => new Uint8Array(n).buffer;
const list = (b: unknown) => [...new Uint8Array(b as ArrayBuffer)];

describe('passkey data, between the server\'s JSON and the browser\'s buffers', () => {
  it('round-trips base64url, including the characters and padding that differ from plain base64', () => {
    // 0xfb 0xff encodes to "+/8=" in base64: every difference at once.
    expect(toBase64Url(bytes(0xfb, 0xff))).toBe('-_8');
    expect(list(fromBase64Url('-_8'))).toEqual([0xfb, 0xff]);
    for (const n of [0, 1, 2, 3, 31, 32, 33]) {
      const data = Array.from({ length: n }, (_, i) => (i * 37) % 256);
      expect(list(fromBase64Url(toBase64Url(bytes(...data))))).toEqual(data);
    }
  });

  it('turns registration options into buffers where the browser wants them, and leaves the rest alone', () => {
    const out = creationOptions({
      challenge: toBase64Url(bytes(1, 2, 3)),
      rp: { id: 'log.example', name: 'StrongLog' },
      user: { id: toBase64Url(bytes(9, 9)), name: 'a@b.c', displayName: 'A' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      excludeCredentials: [{ type: 'public-key', id: toBase64Url(bytes(7)) }],
    }) as { challenge: ArrayBuffer; rp: unknown; user: { id: ArrayBuffer; name: string }; excludeCredentials: Array<{ id: ArrayBuffer; type: string }> };
    expect(list(out.challenge)).toEqual([1, 2, 3]);
    expect(list(out.user.id)).toEqual([9, 9]);
    expect(out.user.name).toBe('a@b.c');
    expect(out.rp).toEqual({ id: 'log.example', name: 'StrongLog' });
    expect(list(out.excludeCredentials[0]!.id)).toEqual([7]);
    expect(out.excludeCredentials[0]!.type).toBe('public-key');
  });

  it('turns sign-in options into buffers, with or without a list of allowed passkeys', () => {
    const bare = requestOptions({ challenge: toBase64Url(bytes(4)), rpId: 'log.example' }) as { challenge: ArrayBuffer; allowCredentials?: unknown };
    expect(list(bare.challenge)).toEqual([4]);
    expect('allowCredentials' in bare).toBe(false);
    const listed = requestOptions({ challenge: 'AA', allowCredentials: [{ type: 'public-key', id: toBase64Url(bytes(5, 6)) }] }) as { allowCredentials: Array<{ id: ArrayBuffer }> };
    expect(list(listed.allowCredentials[0]!.id)).toEqual([5, 6]);
  });

  it('writes what the device answered as the JSON the server verifies', () => {
    const made = credentialToJson({
      id: 'abc',
      rawId: bytes(1),
      type: 'public-key',
      authenticatorAttachment: 'platform',
      getClientExtensionResults: () => ({ credProps: { rk: true } }),
      response: { clientDataJSON: bytes(2), attestationObject: bytes(3), getTransports: () => ['internal'] },
    });
    expect(made).toEqual({
      id: 'abc',
      rawId: 'AQ',
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: { credProps: { rk: true } },
      response: { clientDataJSON: 'Ag', attestationObject: 'Aw', transports: ['internal'] },
    });
    // A sign-in answer: other fields, and a missing user handle is left out rather than sent as null.
    const used = credentialToJson({
      id: 'abc', rawId: bytes(1), type: 'public-key',
      response: { clientDataJSON: bytes(2), authenticatorData: bytes(4), signature: bytes(5), userHandle: null },
    });
    expect(used.response).toEqual({ clientDataJSON: 'Ag', authenticatorData: 'BA', signature: 'BQ' });
    expect(used.clientExtensionResults).toEqual({});
  });
});
