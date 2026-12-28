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
const gqlError = (code: string, extensions: Record<string, unknown> = {}, message = code) =>
  Object.assign(new Error(code), { response: { errors: [{ message, extensions: { code, ...extensions } }] } });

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
// The page's own script posts with kit's `x-sveltekit-action` header and shows the answer in place; a plain form post has no such header.
const form = (fields: Record<string, string>, enhanced = true) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return new Request('http://localhost/app/user/user-9?/deleteUser', { method: 'POST', body, headers: enhanced ? { 'x-sveltekit-action': 'true' } : {} });
};
const ADMIN = { id: 'admin-1', roles: ['ADMIN'] };
const run = async (fields: Record<string, string>, user: { id: string; roles: string[] } | null = ADMIN, id = 'user-9', enhanced = true) => {
  const a = await actions();
  return Promise.resolve((a as Record<string, (e: unknown) => unknown>).deleteUser!({
    params: { id }, request: form(fields, enhanced), locals: { user, token: 'tok' }, url: new URL(`http://localhost/app/user/${id}`),
  })).catch((e: unknown) => e) as Promise<Record<string, any>>;
};
const good = { reason: 'abuse report 4411', confirm: 'bob', userId: 'user-9' };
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
    expect(r).toMatchObject({ status: 404 });
    expect(r).not.toMatchObject({ status: 303 });
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(0);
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
    mutation = async () => { throw Object.assign(new Error('x'), { response: { errors: [{ message: 'A reason is required.', extensions: { code: 'BAD_USER_INPUT' } }] } }); };
    const r = await run(good);
    expect(r).toMatchObject({ status: 400 });
    expect(r.data.adminDelete.error).toBe('A reason is required.');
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

describe('3b. the account the admin looked at is the one deleted', () => {
  it('refuses when the reference now holds a different account (a freed handle, reused)', async () => {
    profile = { user: { ...TARGET, id: 'user-77' } }; // the handle bob now belongs to someone new
    const r = await run(good, ADMIN, 'bob');
    expect(r).toMatchObject({ status: 409 });
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(0);
  });
  it('refuses a form with no account id', async () => {
    const r = await run({ reason: good.reason, confirm: 'bob' });
    expect(r).toMatchObject({ status: 409 });
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(0);
  });
  it('a user with neither handle nor GitHub name is confirmed by id, and can be deleted', async () => {
    profile = { user: { ...TARGET, handle: null, githubUsername: null } };
    expect(await run({ ...good, confirm: 'user-9' })).toMatchObject({ deleted: { id: 'user-9' } });
  });
});

describe('the loader for the admin view', () => {
  const load = async (user: { id: string; roles: string[] } | null, search = '') => {
    const l = (await import('./+page.server')).load as (e: unknown) => Promise<Record<string, unknown>>;
    return l({ params: { id: 'user-9' }, locals: { user, token: 'tok' }, url: new URL(`http://localhost/app/user/user-9${search}`) });
  };
  beforeEach(() => { mockRequest.mockImplementation(async (q: string) => (q === USER_PROFILE_QUERY ? profile : { heldWorkers: { items: [], total: 0 } })); });
  it.each([['ADMIN', true], ['OWNER', true], ['user', false]])('role %s: canAdminDelete is %s', async (role, expected) => {
    expect((await load({ id: 'a', roles: [role] })).canAdminDelete).toBe(expected);
  });
  it('an impersonated session (no roles) is not offered the action', async () => {
    expect((await load({ id: 'a', roles: [] })).canAdminDelete).toBe(false);
  });
  it('reauthDelete is a fixed boolean, only for an admin back from the sign-in', async () => {
    expect((await load(ADMIN, '?reauth=delete')).reauthDelete).toBe(true);
    expect((await load(ADMIN, '?reauth=x')).reauthDelete).toBe(false);
    expect((await load({ id: 'a', roles: [] }, '?reauth=delete')).reauthDelete).toBe(false);
  });
  it('after the deletion a reload finds nobody under the reference', async () => {
    profile = { user: null };
    await expect(load(ADMIN)).rejects.toMatchObject({ status: 404 });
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
  it.each([[false], [null], [undefined]])('is not claimed when the mutation answers %s without an error', async (answer) => {
    mutation = async () => ({ deleteUser: answer });
    const r = await run(good);
    expect(r).not.toMatchObject({ deleted: expect.anything() });
    expect(r).toMatchObject({ status: 500 });
  });
  it('answers from the mutation, names the account deleted, and reads the target only before the call', async () => {
    const r = await run(good);
    expect(r).toMatchObject({ deleted: { id: 'user-9' } });
    expect(JSON.stringify(r)).not.toContain(good.reason);
    const order = mockRequest.mock.calls.map(([q]) => q);
    expect(order).toEqual([USER_PROFILE_QUERY, ADMIN_DELETE_USER_MUTATION]);
  });
});


describe('portal#3690 (a) a plain form post, with no script, lands on a page that reads nothing', () => {
  it('redirects to the static done page: no target data in the URL, and the account is not read after the mutation', async () => {
    const r = await run(good, ADMIN, 'hrn:user:bob', false);
    expect(r).toMatchObject({ status: 303, location: '/app/user-deleted' });
    expect(r.location).not.toMatch(/bob|user-9|abuse/);
    expect(mockRequest.mock.calls.map(([q]) => q)).toEqual([USER_PROFILE_QUERY, ADMIN_DELETE_USER_MUTATION]);
  });
  it('a refused plain post is not redirected: the form comes back with its error', async () => {
    mutation = async () => { throw gqlError('SOLE_ORG_OWNER', { organizations: [{ id: 'o1', name: 'Acme' }] }); };
    expect(await run(good, ADMIN, 'user-9', false)).toMatchObject({ status: 409 });
  });
  it('the done page has no loader of its own, so nothing reads the deleted account', async () => {
    const { readdirSync } = await import('node:fs');
    const files = readdirSync(new URL('../../user-deleted/', import.meta.url));
    expect(files.filter((f) => f.startsWith('+page.server') || f.startsWith('+page.ts') || f.startsWith('+layout'))).toEqual([]);
  });
  it('the done page names no one', async () => {
    const { render } = await import('svelte/server');
    const Page = (await import('../../user-deleted/+page.svelte')).default;
    const html = render(Page, { props: {} }).body;
    expect(html).toContain('admin-delete-done-page');
    expect(html).not.toMatch(/bob|@/);
  });
});

describe('portal#3690 (c) the sign-in sentence follows the act, the rule does not', () => {
  it('the admin door asks for the admin sentence and the same fresh-sign-in reason', async () => {
    mutation = async () => { throw gqlError('FRESH_SIGN_IN_REQUIRED'); };
    const r = await run(good);
    const u = new URL(r.location, 'http://localhost');
    expect(u.searchParams.get('act')).toBe('delete-other-account');
    expect(u.searchParams.get('reason')).toBe('fresh-sign-in');
    expect(u.searchParams.get('redirect')).toBe('/app/user/user-9?reauth=delete');
  });
});

describe('portal#3690 (d) the blocking organizations are the server\'s `organizations`', () => {
  it('an empty or missing list gets a sentence with no colon promising one', async () => {
    for (const ext of [{ organizations: [] }, {}, { orgs: [{ id: 'o', name: 'O' }] }]) {
      mutation = async () => { throw gqlError('SOLE_ORG_OWNER', ext, 'Transfer ownership of these organizations first:'); };
      const r = await run(good);
      expect(r.data.adminDelete.blockingOrgs).toEqual([]);
      expect(r.data.adminDelete.error).not.toMatch(/:\s*$/);
      expect(r.data.adminDelete.error).not.toContain('these organizations first');
    }
  });
  it('a list gets the sentence that introduces it', async () => {
    mutation = async () => { throw gqlError('SOLE_ORG_OWNER', { organizations: [{ id: 'o', name: 'O' }] }, 'Transfer ownership of these organizations first:'); };
    expect((await run(good)).data.adminDelete.error).toBe('Transfer ownership of these organizations first:');
  });
});

describe('portal#3690 (e) a non-admin\'s blocked attempt is still the uniform refusal', () => {
  it('gets the 404 and no organization name or id, whatever the server would have said', async () => {
    mutation = async () => { throw gqlError('SOLE_ORG_OWNER', { organizations: [{ id: 'org-secret', name: 'Secret Co' }] }); };
    const r = await run(good, { id: 'u2', roles: [] });
    expect(r).toMatchObject({ status: 404 });
    expect(JSON.stringify(r)).not.toMatch(/Secret Co|org-secret|sole/i);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('portal#3690 (5) an empty-string handle is no handle', () => {
  it('falls back to the GitHub name, not to an empty confirmation', async () => {
    profile = { user: { ...TARGET, handle: '', githubUsername: 'bob-gh' } };
    expect(await run({ ...good, confirm: 'bob-gh' })).toMatchObject({ deleted: { id: 'user-9' } });
    expect(await run({ ...good, confirm: '' })).toMatchObject({ status: 400 });
  });
});

describe('9. the admin\'s own row offers no deletion (QAHZ a: self-deletion stays at /app/account)', () => {
  const OWN = { ...TARGET, id: ADMIN.id, handle: 'root', urn: 'hrn:user:root' };
  const load = async (user: { id: string; roles: string[] } | null, search = '', ref = ADMIN.id) => {
    const l = (await import('./+page.server')).load as (e: unknown) => Promise<Record<string, unknown>>;
    return l({ params: { id: ref }, locals: { user, token: 'tok' }, url: new URL(`http://localhost/app/user/${ref}${search}`) });
  };
  beforeEach(() => {
    profile = { user: OWN };
    mockRequest.mockImplementation(async (q: string) => (q === USER_PROFILE_QUERY ? profile : q === ADMIN_DELETE_USER_MUTATION ? mutation() : { heldWorkers: { items: [], total: 0 } }));
  });
  it('the loader does not offer the action on the admin\'s own account, nor arm it from the return URL', async () => {
    expect(await load(ADMIN)).toMatchObject({ canAdminDelete: false, reauthDelete: false });
    expect((await load(ADMIN, '?reauth=delete')).reauthDelete).toBe(false);
  });
  it.each(['root', 'hrn:user:root'])('the own row is found by the resolved id, whatever the reference in the URL: %s', async (ref) => {
    expect(await load(ADMIN, '', ref)).toMatchObject({ canAdminDelete: false, reauthDelete: false });
    const r = await run({ reason: 'x', confirm: 'root', userId: ADMIN.id }, ADMIN, ref);
    expect(r).toMatchObject({ status: 403 });
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(0);
  });
  it('another account is still offered it (the pin is about the own row, not the view)', async () => {
    profile = { user: TARGET };
    expect(await load(ADMIN, '', 'user-9')).toMatchObject({ canAdminDelete: true });
  });
  it('a forged post for the own row is refused before anything is sent, and points at the account page', async () => {
    const r = await run({ reason: 'x', confirm: 'root', userId: ADMIN.id }, ADMIN, ADMIN.id);
    expect(r).toMatchObject({ status: 403 });
    expect(r.data.adminDelete.error).toContain('/app/account');
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(0);
  });
  it('the refusal does not depend on the reason or the typed handle being right', async () => {
    for (const fields of [{ reason: '', confirm: '', userId: '' }, { reason: 'abuse report 4411', confirm: 'root', userId: ADMIN.id }]) {
      expect(await run(fields, ADMIN, ADMIN.id)).toMatchObject({ status: 403 });
    }
    expect(calls(ADMIN_DELETE_USER_MUTATION)).toHaveLength(0);
  });
  it('a non-admin still gets the uniform 404 for the admin\'s row, not this refusal', async () => {
    expect(await run(good, { id: 'u2', roles: [] }, ADMIN.id)).toMatchObject({ status: 404 });
  });
});
