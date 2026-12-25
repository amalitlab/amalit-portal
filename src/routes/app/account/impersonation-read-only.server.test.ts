/**
 * portal#3551 — delete account under an impersonation session. The server refuses it (IMPERSONATION_READ_ONLY); the page said
 * "Something went wrong on our side." It now says the session is read-only and nothing was changed, keeps the session,
 * and offers nothing to retry. Any other fault keeps the generic text.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
import { actions } from './+page.server';
import { impersonationReadOnlySentence } from '$lib/impersonation-read-only';

const refusal = (code: string) => ({ response: { errors: [{ message: 'server prose', extensions: { code } }] }, request: {} });
const GENERIC = 'Something went wrong on our side.';
const ev = () => {
  const fd = new FormData();
  fd.set('confirm', 'DELETE');
  const cookies = { delete: vi.fn() };
  return { cookies, ev: { locals: { token: 't', user: { id: 'u1' }, impersonation: { adminId: 'a1' } }, request: { formData: async () => fd }, cookies } as never };
};

beforeEach(() => {
  request.mockReset();
});

describe('portal#3551: delete account while impersonating', () => {
  it('IMPERSONATION_READ_ONLY shows the read-only sentence, keeps the session and lists no blocking orgs', async () => {
    request.mockRejectedValueOnce(refusal('IMPERSONATION_READ_ONLY'));
    const { ev: e, cookies } = ev();
    const result = (await actions.deleteAccount(e)) as { status: number; data: { deleteError: string; blockingOrgs: unknown[] } };
    expect(result.status).toBe(403);
    expect(result.data.deleteError).toBe(impersonationReadOnlySentence());
    expect(result.data.blockingOrgs).toEqual([]);
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('a fault that is not an impersonation refusal still shows the generic text', async () => {
    request.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    const { ev: e } = ev();
    const result = (await actions.deleteAccount(e)) as { status: number; data: { deleteError: string } };
    expect(result.status).toBe(500);
    expect(result.data.deleteError).toBe(GENERIC);
  });
});
