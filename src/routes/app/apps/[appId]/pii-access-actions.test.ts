/** portal#3335 — the two writes answer for their own block, and a refusal of the App is a 404, not a 400. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setPiiAccessList, setSecurityReviewers } from './pii-access-actions';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
const gqlError = (code: string) => ({ response: { errors: [{ message: 'x', extensions: { code } }] } });
const ev = (pairs: [string, string][]) => {
  const fd = new FormData();
  for (const [k, v] of pairs) fd.append(k, v);
  return { request: { formData: async () => fd } as Request, params: { appId: 'app-1' }, locals: { token: 't' } };
};
beforeEach(() => { request.mockReset(); });

describe('setPiiAccessList', () => {
  it('answers for the list block on success', async () => {
    request.mockResolvedValue({});
    expect(await setPiiAccessList(ev([['kind', 'PATH'], ['pattern', 'a']]))).toMatchObject({ piiAccess: { block: 'list', ok: true } });
  });
  it('a refusal is a 400 for the list block with the server code', async () => {
    request.mockRejectedValue(gqlError('PII_ACCESS_PATTERN_INVALID'));
    const r = (await setPiiAccessList(ev([['kind', 'PATH'], ['pattern', 'a']]))) as { status: number; data: any };
    expect(r.status).toBe(400);
    expect(r.data.piiAccess).toMatchObject({ block: 'list', ok: false, code: 'PII_ACCESS_PATTERN_INVALID' });
  });
  it('a person the server does not admit (a platform admin on a person-owned App) gets 404, and nothing is claimed saved', async () => {
    request.mockRejectedValue(gqlError('APP_NOT_FOUND'));
    const r = (await setPiiAccessList(ev([['kind', 'PATH'], ['pattern', 'a']]))) as { status: number; data: any };
    expect(r.status).toBe(404);
    expect(r.data.piiAccess.ok).toBe(false);
  });
  it('an emptied list never reaches the server', async () => {
    const r = (await setPiiAccessList(ev([['kind', 'PATH'], ['pattern', '']]))) as { status: number };
    expect(r.status).toBe(400);
    expect(request).not.toHaveBeenCalled();
  });
});

describe('setSecurityReviewers', () => {
  it('answers for the reviewers block, and naming nobody is saved', async () => {
    request.mockResolvedValue({});
    expect(await setSecurityReviewers(ev([]))).toMatchObject({ piiAccess: { block: 'reviewers', ok: true } });
    expect(request.mock.calls[0][1]).toEqual({ appRef: 'app-1', userRefs: [] });
  });
});
