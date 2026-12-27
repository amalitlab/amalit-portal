/**
 * portal#3646 — a platform admin deletes another user's account from /app/user/[id], through deleteUser(userRef, reason)
 * (amalit-server#8539, hrn:node:hadronmemory.com:specs:cor:aut:020:03). The action: admins only and nothing learned by
 * anyone else (items 1), a reason of 1 to 500 characters (2), the typed handle (3), fresh sign-in then the passkey step
 * (4), a return URL with no reason and no typed handle (5), the impersonation refusal (6), the server's refusals as
 * worded (7), and a success read from the mutation's answer (8).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_DELETE_USER_MUTATION, USER_PROFILE_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: (...a: unknown[]) => mockRequest(...a) }) }));

const TARGET = { id: 'user-9', handle: 'bob', urn: 'hrn:user:bob', githubUsername: null, avatarUrl: null };
const gqlError = (code: string, extensions: Record<string, unknown> = {}) =>
  Object.assign(new Error(code), { response: { errors: [{ message: code, extensions: { code, ...extensions } }] } });

let profile: unknown;
let mutation: () => Promise<unknown>;
beforeEach(() => {
  mockRequest.mockReset();
  profile = { user: TARGET };
  mutation = async () => ({ deleteUser: true });
  mockRequest.mockImplementation(async (q: string) => (q === USER_PROFILE_QUERY ? profile : q === ADMIN_DELETE_USER_MUTATION ? mutation() : {}));
});

async function actions() {
  return (await import('./+page.server')).actions;
}
const form = (fields: Record<string, string>) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return new Request('http://localhost/app/user/user-9?/deleteUser', { method: 'POST', body });
};
const ADMIN = { id: 'admin-1', roles: ['ADMIN'] };
const run = async (fields: Record<string, string>, user: { id: string; roles: string[] } | null = ADMIN, id = 'user-9') => {
  const a = await actions();
  return Promise.resolve((a as Record<string, (e: unknown) => unknown>).deleteUser!({
    params: { id }, request: form(fields), locals: { user, token: 'tok' }, url: new URL(`http://localhost/app/user/${id}`),
  })).catch((e: unknown) => e) as Promise<Record<string, any>>;
};
const good = { reason: 'abuse report 4411', confirm: 'bob' };
const calls = (q: string) => mockRequest.mock.calls.filter(([x]) => x === q);

describe('1. admins only, and everyone else learns nothing', () => {
  const missing = () => { profile = { user: null }; };
  it('a non-admin gets one answer for an existing user, a missing user and a stale session, and the server is never asked', async () => {
    const answers: unknown[] = [];
    answers.push(await run(good, { id: 'u2', roles: [] }));
    missing();
    answers.push(await run(good, { id: 'u2', roles: ['user'] }));
    mutation = async () => { throw gqlError('FRESH_SIGN_IN_REQUIRED'); };
    answers.push(await run(good, { id: 'u2', roles: [] }, 'nobody'));
    for (const a of answers) expect(a).toMatchObject({ status: 404 });
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    expect(mockRequest).not.toHaveBeenCalled();
  });
  it('a server FORBIDDEN is the same answer, so a lapsed admin learns nothing either', async () => {
    mutation = async () => { throw gqlError('FORBIDDEN'); };
    const [a, b] = [await run(good), await run(good, { id: 'u2', roles: [] })];
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('a stale non-admin session is not sent to sign in again for this action', async () => {
    mutation = async () => { throw gqlError('FRESH_SIGN_IN_REQUIRED'); };
    const r = await run(good, { id: 'u2', roles: [] });
    expect(r).not.toMatchObject({ status: 303 });
  });
});

describe('2. the reason: 1 to 500 characters after trimming', () => {
  it.each([['blank', '   '], ['empty', ''], ['501 characters', 'x'.repeat(501)], ['501 code points', '😀'.repeat(501)]])('%s is refused and never sent', async (_n, reason) => {
    const r = await run({ ...good, reason });
    expect(r).toMatchObject({ status: 400 });
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(0);
  });
  it.each([['one character', 'x'], ['500 characters', 'x'.repeat(500)], ['500 code points', '😀'.repeat(500)]])('%s is sent, trimmed', async (_n, reason) => {
    await run({ ...good, reason: `  ${reason}  ` });
    expect(calls(ADMIN_DELETE_USER_MUTATION)[0]![1]).toEqual({ userRef: 'user-9', reason });
  });
  it('a server refusal is shown as the server worded it, with the reason kept', async () => {
    mutation = async () => { throw gqlError('BAD_USER_INPUT'); };
    const r = await run(good);
    expect(r).toMatchObject({ status: 400 });
    expect(r.data.adminDelete.error).toBe('BAD_USER_INPUT');
    expect(r.data.adminDelete.reason).toBe(good.reason);
  });
});

describe('3. the admin types the target\'s handle', () => {
  it.each([['nothing', ''], ['another handle', 'alice'], ['the wrong case', 'BOB']])('%s does not confirm', async (_n, confirm) => {
    const r = await run({ ...good, confirm });
    expect(r).toMatchObject({ status: 400 });
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(0);
  });
  it('the handle is read from the server for the target, never from the form', async () => {
    await run({ ...good, confirm: 'bob', handle: 'mallory' });
    expect(calls(USER_PROFILE_QUERY)[0]![1]).toEqual({ ref: 'user-9' });
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(1);
  });
  it('asks the server to delete the resolved id, not the URL reference', async () => {
    await run(good, ADMIN, 'hrn:user:bob');
    expect(calls(ADMIN_DELETE_USER_MUTATION)[0]![1]).toMatchObject({ userRef: 'user-9' });
  });
});

describe('4 and 5. fresh sign-in, then the passkey step; the way back carries no reason', () => {
  it('a stale sign-in goes to sign in again and back to this page, armed by nothing', async () => {
    mutation = async () => { throw gqlError('FRESH_SIGN_IN_REQUIRED'); };
    const r = await run(good, ADMIN, 'hrn:user:bob');
    expect(r).toMatchObject({ status: 303 });
    const url = new URL(r.location, 'http://localhost');
    expect(url.pathname).toBe('/signin');
    expect(url.searchParams.get('reason')).toBe('fresh-sign-in');
    const back = url.searchParams.get('redirect')!;
    expect(back).toBe('/app/user/user-9?reauth=delete');
    for (const secret of [good.reason, 'abuse', 'bob']) expect(r.location.toLowerCase()).not.toContain(encodeURIComponent(secret).toLowerCase());
    expect(back).not.toMatch(/reason|confirm|handle/);
  });
  it('then the passkey step: the deletion is pending and is not checked for sign-in age again', async () => {
    let n = 0;
    mutation = async () => {
      n++;
      if (n === 1) throw gqlError('FRESH_SIGN_IN_REQUIRED');
      throw gqlError('PASSKEY_CONFIRMATION_REQUIRED', { requestId: 'req-1', ceremonyUrl: 'http://localhost:4000/confirmations/req-1' });
    };
    expect(await run(good)).toMatchObject({ status: 303 });
    const second = await run(good);
    expect(second).toMatchObject({ deleteConfirmation: { kind: 'pending' } });
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(2);
    expect(second).not.toMatchObject({ status: 303 });
  });
});

describe('6. an impersonated session', () => {
  it('shows the server\'s refusal as worded and keeps everything', async () => {
    mutation = async () => { throw gqlError('IMPERSONATION_READ_ONLY'); };
    const r = await run(good);
    expect(r).toMatchObject({ status: 403 });
    expect(r.data.adminDelete.error).toMatch(/read-only/);
  });
});

describe('7. the server\'s refusals', () => {
  it('names every blocking organization by id and name, deletes nothing, and keeps the reason in the form', async () => {
    const organizations = [{ id: 'org-1', name: 'Acme' }, { id: 'org-2', name: 'Beta' }];
    mutation = async () => { throw gqlError('SOLE_ORG_OWNER', { organizations }); };
    const r = await run(good);
    expect(r).toMatchObject({ status: 409 });
    expect(r.data.adminDelete.blockingOrgs).toEqual(organizations);
    expect(r.data.adminDelete.reason).toBe(good.reason);
    expect(JSON.stringify(r)).not.toContain('"confirm"');
  });
  it('the next attempt is a fresh call: nothing is remembered', async () => {
    let n = 0;
    mutation = async () => { if (++n === 1) throw gqlError('SOLE_ORG_OWNER', { organizations: [{ id: 'o', name: 'O' }] }); return { deleteUser: true }; };
    expect(await run(good)).toMatchObject({ status: 409 });
    expect(await run(good)).toMatchObject({ deleted: { id: 'user-9' } });
  });
});

describe('8. success', () => {
  it('answers from the mutation, names the account deleted, and reads the target only before the call', async () => {
    const r = await run(good);
    expect(r).toMatchObject({ deleted: { id: 'user-9' } });
    expect(JSON.stringify(r)).not.toContain(good.reason);
    const order = mockRequest.mock.calls.map(([q]) => q);
    expect(order).toEqual([USER_PROFILE_QUERY, ADMIN_DELETE_USER_MUTATION]);
  });
});
