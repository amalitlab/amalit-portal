/**
 * portal#3312 — minting a key no longer happens in the call when the server asks for a passkey
 * (hadron-server#7225, `createUserApiKey` always). The page shows the act as pending, never shows a key, and says so
 * when the person has no passkey. A server with the switches off still acts in the call, so its key still shows.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
import { actions } from './+page.server';

const ID = '01a28c77c33a734c903a63fce7611cf8';
const LINK = `http://localhost:4000/confirmations/${ID}`;
const refusal = (extensions: Record<string, unknown>) => ({ response: { errors: [{ message: 'server words', extensions }] }, request: {} });
const create = (label = 'laptop') => {
  const fd = new FormData();
  fd.set('label', label);
  fd.set('_kind', 'createUserApiKey');
  return { locals: { token: 'synthetic-session' }, request: { formData: async () => fd } } as never;
};
const data = (result: unknown) => (result as { data?: Record<string, unknown> }).data ?? (result as Record<string, unknown>);

beforeEach(() => {
  request.mockReset();
});

describe('portal#3312 createUserApiKey', () => {
  it('PASSKEY_CONFIRMATION_REQUIRED: pending with the link, no key, no success, no error banner text', async () => {
    request.mockRejectedValueOnce(refusal({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: ID, ceremonyUrl: LINK }));
    const result = data(await actions.create(create()));
    expect(result.confirmation).toEqual({ kind: 'pending', ceremonyUrl: LINK });
    expect(result.rawKey).toBeUndefined();
    expect(result.success).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain('server words');
    expect(JSON.stringify(result)).not.toContain('"type":"error"');
  });

  it.each(['IMPERSONATION', 'RUN', 'WORKER_SESSION', 'APP_KEY'] as const)('PASSKEY_CONFIRMATION_UNAVAILABLE (%s): unavailable with the reason, no key, no ceremony link, no error banner' , async (reason) => {
    request.mockRejectedValueOnce(refusal({ code: 'PASSKEY_CONFIRMATION_UNAVAILABLE', reason }));
    const result = data(await actions.create(create()));
    expect(result.confirmation).toEqual({ kind: 'unavailable', reason });
    expect(result.rawKey).toBeUndefined();
    expect(result.success).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain('confirmations');
    expect(JSON.stringify(result)).not.toContain('server words');
    expect(JSON.stringify(result)).not.toContain('"type":"error"');
  });

  it('PASSKEY_CONFIRMATION_REQUIRED with no request id: a plain refusal, not pending and not unavailable', async () => {
    request.mockRejectedValueOnce(refusal({ code: 'PASSKEY_CONFIRMATION_REQUIRED' }));
    const result = data(await actions.create(create()));
    expect(result.confirmation).toEqual({ kind: 'no-request' });
    expect(result.rawKey).toBeUndefined();
  });

  it('PASSKEY_REGISTRATION_REQUIRED: a passkey must be registered first', async () => {
    request.mockRejectedValueOnce(refusal({ code: 'PASSKEY_REGISTRATION_REQUIRED' }));
    expect(data(await actions.create(create())).confirmation).toEqual({ kind: 'registration' });
  });

  it('PASSKEY_COOLING_OFF: the passkey is too new; nothing was made, and the end is shown', async () => {
    request.mockRejectedValueOnce(refusal({ code: 'PASSKEY_COOLING_OFF', windowEndsAt: '2026-12-20T12:00:00.000Z' }));
    const result = data(await actions.create(create()));
    expect(result.confirmation).toEqual({ kind: 'cooling-off', windowEndsAt: '2026-12-20T12:00:00.000Z' });
    expect(result.rawKey).toBeUndefined();
  });

  it('ACT_CONFIRMATION_LIMIT: too many open requests', async () => {
    request.mockRejectedValueOnce(refusal({ code: 'ACT_CONFIRMATION_LIMIT' }));
    expect(data(await actions.create(create())).confirmation).toEqual({ kind: 'limit' });
  });

  it('a server that acts in the call (switches off) still shows the new key', async () => {
    request.mockResolvedValueOnce({ createUserApiKey: { rawKey: 'hdr_user_synthetic', userApiKey: { id: 'k1', keyPreview: 'hdr_user_syn…', label: 'laptop' } } });
    const result = data(await actions.create(create()));
    expect(result).toMatchObject({ success: 'mint', rawKey: 'hdr_user_synthetic' });
    expect(result.confirmation).toBeUndefined();
  });

  it('any other refusal stays an error banner and is not a confirmation', async () => {
    request.mockRejectedValueOnce(refusal({ code: 'FORBIDDEN' }));
    const result = await actions.create(create());
    expect(data(result).confirmation).toBeUndefined();
    expect(result).toMatchObject({ status: 500 });
  });
});
