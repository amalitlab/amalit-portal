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
    // The result is the refused form and nothing else: no key, no success marker.
    expect(Object.keys((result as { data: object }).data)).toStrictEqual(['form']);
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

const act = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return { locals: { token: 't', impersonation: { adminId: 'a1' } }, request: { formData: async () => fd } } as never;
};

describe('portal#3636: the other key acts while impersonating', () => {
  it('revoke shows the read-only sentence, not the generic text', async () => {
    request.mockRejectedValueOnce(refusal('IMPERSONATION_READ_ONLY'));
    const result = await actions.revoke(act({ id: 'k1', _kind: 'revokeUserApiKey' }));
    expect(text(result)).toBe(impersonationReadOnlySentence());
    // The whole message, not only its text: `readOnly` is what the dialog keys on, and nothing else rides along.
    expect((result as { status: number; data?: { message?: unknown } }).status).toBe(403);
    expect(((result as { form?: { message?: unknown } }).form ?? (result as { data?: { form?: { message?: unknown } } }).data?.form)?.message).toStrictEqual({
      type: 'error', text: impersonationReadOnlySentence(), readOnly: true,
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('revoke keeps its words for another fault', async () => {
    request.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    expect(text(await actions.revoke(act({ id: 'k1', _kind: 'revokeUserApiKey' })))).toBe('Something went wrong on our side.');
  });

  it('hide shows the read-only sentence for the key, as a refusal', async () => {
    request.mockRejectedValueOnce(refusal('IMPERSONATION_READ_ONLY'));
    const result = (await actions.visibility(act({ id: 'k1', hidden: 'true' }))) as { status: number; data: { visibility: { type: string; id: string; text: string } } };
    expect(result.status).toBe(403);
    expect(result.data.visibility).toStrictEqual({ type: 'error', id: 'k1', text: impersonationReadOnlySentence() });
  });

  it('delete shows the read-only sentence and offers no reload', async () => {
    request.mockRejectedValueOnce(refusal('IMPERSONATION_READ_ONLY'));
    const result = (await actions.delete(act({ id: 'k1' }))) as { status: number; data: { deletion: object } };
    expect(result.status).toBe(403);
    expect(result.data.deletion).toStrictEqual({ type: 'error', text: impersonationReadOnlySentence() });
  });
});

describe('portal#3636: the page knows it is impersonating', () => {
  it('says so while impersonating, on a read that worked and on one that did not', async () => {
    request.mockResolvedValueOnce({ myUserApiKeys: { nodes: [], pageInfo: { hasNextPage: false } } });
    expect(((await load(loadEv({ adminId: 'a1' }))) as { impersonating?: boolean }).impersonating).toBe(true);
    request.mockRejectedValueOnce(refusal('FORBIDDEN'));
    expect(((await load(loadEv({ adminId: 'a1' }))) as { impersonating?: boolean }).impersonating).toBe(true);
  });

  it('says not when nobody is impersonating', async () => {
    request.mockResolvedValueOnce({ myUserApiKeys: { nodes: [], pageInfo: { hasNextPage: false } } });
    expect(((await load(loadEv(null))) as { impersonating?: boolean }).impersonating).toBe(false);
  });
});
