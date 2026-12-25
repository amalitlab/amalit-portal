/**
 * portal#3551 — API-key save and the key list under an impersonation session.
 *
 * The server refuses every write for an impersonated credential (IMPERSONATION_READ_ONLY). The page said "Something went
 * wrong on our side." for that, which tells the person it is a fault of ours. It is the rule working, so the page says
 * so, once, with nothing offered. A list read refused while impersonating reads the same; any other fault keeps its words.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
import { actions, load } from './+page.server';
import { impersonationReadOnlySentence } from '$lib/impersonation-read-only';

const refusal = (code: string) => ({ response: { errors: [{ message: 'server prose', extensions: { code } }] }, request: {} });
const GENERIC = 'Something went wrong on our side.';
const create = () => {
  const fd = new FormData();
  fd.set('label', 'laptop');
  fd.set('_kind', 'createUserApiKey');
  return { locals: { token: 't', impersonation: { adminId: 'a1' } }, request: { formData: async () => fd } } as never;
};
const loadEv = (impersonation: unknown) => ({ locals: { token: 't', impersonation }, url: new URL('http://localhost/app/account/api-keys') }) as never;
const text = (r: unknown) => ((r as { data?: { form?: { message?: { text?: string } } } }).data?.form?.message?.text);

beforeEach(() => {
  request.mockReset();
});

describe('portal#3551: saving an API key while impersonating', () => {
  it('IMPERSONATION_READ_ONLY shows the read-only sentence, not the generic text, and no key', async () => {
    request.mockRejectedValueOnce(refusal('IMPERSONATION_READ_ONLY'));
    const result = await actions.create(create());
    expect(text(result)).toBe(impersonationReadOnlySentence());
    expect(JSON.stringify(result)).not.toContain(GENERIC);
    expect(JSON.stringify(result)).not.toContain('rawKey');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('a fault that is not an impersonation refusal still shows the generic text', async () => {
    request.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    expect(text(await actions.create(create()))).toBe(GENERIC);
  });
});

describe('portal#3551: reading the key list while impersonating', () => {
  it('a refused read shows the read-only sentence instead of a bare Forbidden', async () => {
    request.mockRejectedValueOnce(refusal('FORBIDDEN'));
    const data = (await load(loadEv({ adminId: 'a1' }))) as { loadError?: string; keys: unknown[] };
    expect(data.loadError).toBe(impersonationReadOnlySentence());
    expect(data.keys).toEqual([]);
  });

  it('marks the read-only answer, so the page offers no reload that cannot succeed', async () => {
    request.mockRejectedValueOnce(refusal('FORBIDDEN'));
    expect(((await load(loadEv({ adminId: 'a1' }))) as { loadReadOnly?: boolean }).loadReadOnly).toBe(true);
    request.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    expect(((await load(loadEv({ adminId: 'a1' }))) as { loadReadOnly?: boolean }).loadReadOnly).toBeFalsy();
  });

  it('IMPERSONATION_READ_ONLY on the read says the same', async () => {
    request.mockRejectedValueOnce(refusal('IMPERSONATION_READ_ONLY'));
    expect(((await load(loadEv({ adminId: 'a1' }))) as { loadError?: string }).loadError).toBe(impersonationReadOnlySentence());
  });

  it('a refused read with no impersonation keeps its own words', async () => {
    request.mockRejectedValueOnce(refusal('FORBIDDEN'));
    expect(((await load(loadEv(null))) as { loadError?: string }).loadError).toBe('server prose');
  });

  it('another fault while impersonating keeps the generic text', async () => {
    request.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    expect(((await load(loadEv({ adminId: 'a1' }))) as { loadError?: string }).loadError).toBe(GENERIC);
  });
});
