/**
 * portal#3551 — add a member as OWNER, change a role to OWNER and create an OWNER invite under an impersonation session.
 * Each said "Something went wrong on our side." for the server's IMPERSONATION_READ_ONLY. Each now says it is a read-only
 * session and that nothing changed; a fault that is not that refusal keeps the generic text.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: async () => undefined }));
import { actions } from './+page.server';
import { impersonationReadOnlySentence } from '$lib/impersonation-read-only';

const refusal = (code: string) => ({ response: { errors: [{ message: 'server prose', extensions: { code } }] }, request: {} });
const GENERIC = 'Something went wrong on our side.';
const ev = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return {
    params: { id: 'org-1' },
    locals: { token: 't', user: { id: 'u1' }, impersonation: { adminId: 'a1' } },
    request: { formData: async () => fd },
    url: new URL('https://portal.example.test/app/orgs/org-1/members'),
  } as never;
};
const messageOf = (r: unknown) => ((r as { data?: { form?: { message?: { text?: string } } }; form?: { message?: { text?: string } } }).data?.form ?? (r as { form?: { message?: { text?: string } } }).form)?.message?.text;

const acts = [
  ['add a member as OWNER', 'add', { _kind: 'addOrgMember', userId: 'u2', role: 'OWNER' }],
  ['change a role to OWNER', 'update', { _kind: 'updateOrgMember', userId: 'u2', role: 'OWNER' }],
  ['remove a member', 'remove', { _kind: 'removeOrgMember', userId: 'u2' }],
  ['leave the organization', 'leave', { _kind: 'leaveOrg' }],
  ['create an OWNER invite', 'invite', { _kind: 'inviteOrgMember', email: 'x@example.com', name: 'X', memberRole: 'OWNER' }],
] as const;

beforeEach(() => {
  request.mockReset();
});

describe.each(acts)('portal#3551 / #3636: %s while impersonating', (_, action, fields) => {
  it('IMPERSONATION_READ_ONLY shows the read-only sentence, not the generic text', async () => {
    request.mockRejectedValueOnce(refusal('IMPERSONATION_READ_ONLY'));
    const result = await actions[action](ev(fields));
    expect(messageOf(result)).toBe(impersonationReadOnlySentence());
    // A refused form, with no confirmation and no invite link.
    expect(Object.keys((result as { data: object }).data)).toStrictEqual(['form']);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('a fault that is not an impersonation refusal still shows the generic text', async () => {
    request.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    expect(messageOf(await actions[action](ev(fields)))).toBe(GENERIC);
  });
});
