import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: mockRequest }),
}));

beforeEach(() => {
  mockRequest.mockReset();
});

async function importActions() {
  const mod = await import('./+page.server');
  return mod.actions;
}

function actionEv(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return {
    locals: { token: 'test-token' },
    request: { formData: async () => fd },
  } as unknown as Parameters<NonNullable<Awaited<ReturnType<typeof importActions>>['update']>>[0];
}

function superFormFrom(result: unknown) {
  return (result as {
    data?: { form?: { errors?: Record<string, string[]>; message?: unknown; valid?: boolean } };
    form?: { errors?: Record<string, string[]>; message?: unknown; valid?: boolean };
  } | undefined)?.data?.form ?? (result as {
    form?: { errors?: Record<string, string[]>; message?: unknown; valid?: boolean };
  } | undefined)?.form;
}

function fieldError(result: unknown, field: string): string | undefined {
  return superFormFrom(result)?.errors?.[field]?.[0];
}

function deleteActionEv(opts: {
  fields?: Record<string, string>;
  locals?: Record<string, unknown>;
} = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(opts.fields ?? {})) fd.set(k, v);
  const cookies = { delete: vi.fn() };
  const ev = {
    locals: opts.locals ?? { token: 'test-token', user: { id: 'u1' } },
    request: { formData: async () => fd },
    cookies,
  } as unknown as Parameters<NonNullable<Awaited<ReturnType<typeof importActions>>['deleteAccount']>>[0];
  return { ev, cookies };
}

describe('account update action', () => {
  it('rejects an invalid handle before calling the API', async () => {
    const actions = await importActions();
    const result = await actions.update(actionEv({ name: 'Ada', handle: 'Ada Lovelace', email: 'ada@example.com' }));
    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'handle')).toEqual(expect.stringContaining('Handle'));
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('rejects an invalid email before calling the API', async () => {
    const actions = await importActions();
    const result = await actions.update(actionEv({ name: 'Ada', handle: 'ada', email: 'not-an-email' }));
    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'email')).toBe('Enter a valid email address.');
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('allows clearing the handle', async () => {
    mockRequest.mockResolvedValueOnce({ updateMyProfile: { id: 'u1' } });
    const actions = await importActions();
    const result = await actions.update(actionEv({ name: 'Ada', handle: '', email: 'ada@example.com' }));
    expect(superFormFrom(result)?.message).toEqual({ type: 'success', text: 'Profile updated.' });
    expect(superFormFrom(result)?.valid).toBe(true);
    expect(mockRequest).toHaveBeenCalledOnce();
  });
});

describe('account update action — a refused email change (hadron-server#1801)', () => {
  it('shows the refusal as an error on the email field, not a banner, and writes nothing else', async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'email cannot be changed here', extensions: { code: 'BAD_USER_INPUT' } }] },
    });
    const actions = await importActions();
    const result = await actions.update(actionEv({ name: 'Ada', handle: 'ada', email: 'new@example.com' }));
    expect(fieldError(result, 'email')).toBe('Changing your email address is not supported here.');
    expect(superFormFrom(result)?.message).toBeUndefined();
    expect(result).toMatchObject({ status: 400 });
  });

  it("keeps the server's own words beside the fixed copy (#1080, item 3)", async () => {
    // A different BAD_USER_INPUT that mentions email (a format check, say) would
    // otherwise be shown only as "not supported here", which is a mislabel. The
    // original text rides along, so the reader always sees what the server said.
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'email is not a valid address', extensions: { code: 'BAD_USER_INPUT' } }] },
    });
    const actions = await importActions();
    const result = await actions.update(actionEv({ name: 'Ada', handle: 'ada', email: 'x@example.com' }));
    expect(superFormFrom(result)?.errors?.email).toEqual([
      'Changing your email address is not supported here.',
      'The server said: email is not a valid address',
    ]);
  });

  it('keeps an email-mentioning error with any OTHER code in the banner (#1080, item 2)', async () => {
    // The guard's code half: only BAD_USER_INPUT is a refused change. A
    // FORBIDDEN that happens to mention email is a banner error like any other.
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'not allowed to change email settings', extensions: { code: 'FORBIDDEN' } }] },
    });
    const actions = await importActions();
    const result = await actions.update(actionEv({ name: 'Ada', handle: 'ada', email: 'ada@example.com' }));
    expect(fieldError(result, 'email')).toBeUndefined();
    expect(superFormFrom(result)?.message).toMatchObject({ type: 'error', text: 'not allowed to change email settings' });
  });

  it('keeps other BAD_USER_INPUT refusals as the banner', async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'handle is taken', extensions: { code: 'BAD_USER_INPUT' } }] },
    });
    const actions = await importActions();
    const result = await actions.update(actionEv({ name: 'Ada', handle: 'ada', email: 'ada@example.com' }));
    expect(fieldError(result, 'email')).toBeUndefined();
    expect(superFormFrom(result)?.message).toMatchObject({ type: 'error', text: 'handle is taken' });
  });
});

describe('account deleteAccount action', () => {
  it('redirects an unauthenticated caller to signin without calling the API', async () => {
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({
      fields: { confirm: 'DELETE' },
      locals: { token: null, user: null },
    });
    await expect(actions.deleteAccount(ev)).rejects.toMatchObject({
      status: 303,
      location: '/signin?redirect=/app/account',
    });
    expect(mockRequest).not.toHaveBeenCalled();
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('rejects a missing/wrong confirmation before calling the API', async () => {
    const actions = await importActions();
    const cases: Record<string, string>[] = [{}, { confirm: 'delete' }, { confirm: 'nope' }];
    for (const fields of cases) {
      const { ev } = deleteActionEv({ fields });
      const result = await actions.deleteAccount(ev);
      expect(result).toMatchObject({ status: 400, data: { deleteError: 'Type DELETE to confirm.' } });
    }
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('deletes the account, clears the session cookie, and redirects to /goodbye', async () => {
    mockRequest.mockResolvedValueOnce({ deleteUser: true });
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    await expect(actions.deleteAccount(ev)).rejects.toMatchObject({ status: 303, location: '/goodbye' });
    expect(mockRequest).toHaveBeenCalledOnce();
    expect(cookies.delete).toHaveBeenCalledWith('hadron_token', { path: '/' });
  });

  // portal#3645: deleteUser answers FRESH_SIGN_IN_REQUIRED for a sign-in older than ten minutes (server#8539).
  const freshRequired = {
    response: { errors: [{ message: 'Sign in again to delete your account', extensions: { code: 'FRESH_SIGN_IN_REQUIRED' } }] },
  };

  it('FRESH_SIGN_IN_REQUIRED: sends the person through a fresh sign-in, back to the confirmation, and deletes nothing', async () => {
    mockRequest.mockRejectedValueOnce(freshRequired);
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const err = (await Promise.resolve(actions.deleteAccount(ev)).catch((e: unknown) => e)) as { status: number; location: string };
    expect(err.status).toBe(303);
    const target = new URL(err.location, 'http://portal.test');
    expect(target.pathname).toBe('/signin');
    expect(target.searchParams.get('reason')).toBe('fresh-sign-in');
    // The return target is a same-origin local path to the confirmation step, never the delete action.
    const back = target.searchParams.get('redirect')!;
    expect(back).toBe('/app/account?reauth=delete');
    expect(back.startsWith('/') && !back.startsWith('//')).toBe(true);
    // The session is kept (the new sign-in replaces it) and exactly the one call was made: no second try.
    expect(cookies.delete).not.toHaveBeenCalled();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('a person with a fresh sign-in is unaffected: the account is deleted as before', async () => {
    mockRequest.mockResolvedValueOnce({ deleteUser: true });
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    await expect(actions.deleteAccount(ev)).rejects.toMatchObject({ status: 303, location: '/goodbye' });
    expect(cookies.delete).toHaveBeenCalledWith('hadron_token', { path: '/' });
  });

  it('surfaces the blocking orgs on a SOLE_ORG_OWNER failure and keeps the session', async () => {
    mockRequest.mockRejectedValueOnce({
      response: {
        errors: [{
          message: 'You are the sole owner of organizations with other members',
          extensions: {
            code: 'SOLE_ORG_OWNER',
            organizations: [
              { id: 'org-1', name: 'Acme' },
              { id: 'org-2', name: 'Mentor Co' },
            ],
          },
        }],
      },
    });
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const result = await actions.deleteAccount(ev);
    expect(result).toMatchObject({ status: 409 });
    const data = (result as { data: { deleteError: string; blockingOrgs: { id: string; name: string }[] } }).data;
    expect(data.deleteError).toContain('sole owner');
    expect(data.blockingOrgs).toEqual([
      { id: 'org-1', name: 'Acme' },
      { id: 'org-2', name: 'Mentor Co' },
    ]);
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('reads only the server\'s `organizations` key: a list under any other key is not the blockers', async () => {
    mockRequest.mockRejectedValueOnce({
      response: {
        errors: [{
          message: 'sole owner',
          extensions: {
            code: 'SOLE_ORG_OWNER',
            soleOwnedOrganizations: [{ id: 'org-9', name: 'Client Co' }],
            orgs: [{ id: 'org-8', name: 'Other' }],
            blockingOrgs: [{ id: 'org-7', name: 'Other' }],
          },
        }],
      },
    });
    const actions = await importActions();
    const { ev } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const result = await actions.deleteAccount(ev);
    expect(result).toMatchObject({ status: 409 });
    expect((result as { data: { blockingOrgs: unknown } }).data.blockingOrgs).toEqual([]);
  });

  it('returns a standard error on other GraphQL failures and keeps the session', async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'boom', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] },
    });
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const result = await actions.deleteAccount(ev);
    expect(result).toMatchObject({ status: 500, data: { deleteError: 'Something went wrong on our side.' } });
    expect(cookies.delete).not.toHaveBeenCalled();
  });
});

describe('account load — returning from a fresh sign-in (portal#3645)', () => {
  const me = { me: { id: 'u1', handle: 'ada', urn: 'hrn:user:ada', githubUsername: null, name: 'Ada', avatarUrl: null, email: 'a@x.io', roles: [] } };
  it.each([
    ['?reauth=delete', true],
    ['?reauth=other', false],
    ['', false],
  ])('%s -> reauthDelete %s', async (search, expected) => {
    mockRequest.mockResolvedValueOnce(me);
    const { load } = await import('./+page.server');
    const out = (await load({ locals: { token: 't', user: { id: 'u1' } }, url: new URL(`http://localhost/app/account${search}`), parent: async () => ({}) } as never)) as { reauthDelete: boolean };
    expect(out.reauthDelete).toBe(expected);
  });
});

describe('account load — the user URN (#998)', () => {
  it('selects urn in ME_QUERY and passes it through to the page', async () => {
    const { ME_QUERY } = await import('$lib/server/queries');
    expect(ME_QUERY).toMatch(/\burn\b/);
    mockRequest.mockResolvedValueOnce({
      me: { id: 'u1', handle: 'ada', urn: 'hrn:user:ada', githubUsername: null, name: 'Ada', avatarUrl: null, email: 'a@x.io', roles: [] },
    });
    const { load } = await import('./+page.server');
    const out = (await load({ locals: { token: 't', user: { id: 'u1' } }, parent: async () => ({}) } as never)) as { user: { urn?: string | null } };
    expect(out.user.urn).toBe('hrn:user:ada');
  });
});

/**
 * #1117: the account loader awaits `me` and then falls back to `locals.user`.
 * The root layout, loading in parallel, clears `locals.user` when its own `me`
 * fails, so the fallback spread `null` and built a user with no id. The loader
 * must fall back to the user it started with.
 */
describe('account load: the root layout clears locals.user mid-load (#1117)', () => {
  it('falls back to the user it started with, not the cleared value', async () => {
    const locals: { token: string | null; user: unknown } = {
      token: 't',
      user: { id: 'u1', name: 'Ada', email: 'a@x.io', roles: ['user'], githubUsername: null, avatarUrl: null },
    };
    mockRequest.mockImplementationOnce(async () => {
      await Promise.resolve();
      locals.user = null;
      locals.token = null;
      throw new Error('HTTP 500');
    });
    const { load } = await import('./+page.server');
    const out = (await load({ locals, parent: async () => ({}) } as never)) as { user: { id?: string; name?: string | null; handle: string | null } };
    expect(out.user).toMatchObject({ id: 'u1', name: 'Ada', handle: null });
  });
});

/**
 * portal#1022 links half: the account page links to the server-hosted passkey
 * registration page. The link exists only while the deployment's
 * `passkey-registration` switch is on — a switched-off surface must not show
 * that the feature exists — and its URL is the portal's PUBLIC_SERVER_URL
 * (the same browser-facing base the Microsoft OAuth hand-over uses), not the
 * internal server-to-server LOCAL_SERVER_URL.
 */
// Registered with a default (registration off) because vi.mock hoists this
// factory above the const: every OTHER loader test in this file runs against
// it too, and a bare vi.fn() would answer undefined and throw mid-load.
const capabilities = vi.fn().mockResolvedValue(new Set<string>());
vi.mock('$lib/server/signing-capability', () => ({
  deploymentCapabilities: () => capabilities(),
}));
import { env as publicEnv } from '$env/dynamic/public';

describe('account load: the passkey-registration link (portal#1022)', () => {
  beforeEach(() => {
    capabilities.mockReset().mockResolvedValue(new Set(['passkey-registration']));
    mockRequest.mockReset().mockResolvedValue({ me: null });
    // portal#1985: with a documented local `.env` (both names shipped in
    // `.env.example`), svelte-kit sync types PUBLIC_SERVER_URL as REQUIRED in
    // the generated ambient — and `delete` on a required property is TS2790,
    // so the documented configuration broke `pnpm check` while CI (no `.env`,
    // template-literal index signature) stayed green. Reflect.deleteProperty
    // is the function form of the delete operator, typed against PropertyKey:
    // legal under both ambient shapes, and it still removes the own property,
    // so the "unset" test below sees a genuine absence after the tests above
    // assigned synthetic bases.
    Reflect.deleteProperty(publicEnv, 'PUBLIC_SERVER_URL');
  });

  it('links to the server-hosted registration page while the switch is on', async () => {
    publicEnv.PUBLIC_SERVER_URL = 'https://server.example';
    const { load } = await import('./+page.server');
    const out = (await load({ locals: { token: 't', user: { id: 'u1' } }, parent: async () => ({}) } as never)) as { passkeysUrl: Promise<string | null> };
    expect(await out.passkeysUrl).toBe('https://server.example/passkeys/register?return=account');
  });

  // Dorian's BLIND P3 (#1860): a configured base may legitimately carry a
  // trailing slash (`https://server.example/`); joining blindly produced
  // `https://server.example//passkeys/register`.
  it('joins one path separator even when the configured base ends in a slash', async () => {
    publicEnv.PUBLIC_SERVER_URL = 'https://server.example/';
    const { load } = await import('./+page.server');
    const out = (await load({ locals: { token: 't', user: { id: 'u1' } }, parent: async () => ({}) } as never)) as { passkeysUrl: Promise<string | null> };
    expect(await out.passkeysUrl).toBe('https://server.example/passkeys/register?return=account');
  });

  // portal#1864 (Basil's LOCAL-delta P3 on #1860): the single-slash pin above
  // lets a `+`-dropped mutant (`/\/$/` — strip exactly one slash) survive,
  // because it strips the one slash that case carries. A base ending in
  // multiple slashes must still join with exactly one separator.
  it('strips every trailing slash, not only one, before joining', async () => {
    publicEnv.PUBLIC_SERVER_URL = 'https://server.example//';
    const { load } = await import('./+page.server');
    const out = (await load({ locals: { token: 't', user: { id: 'u1' } }, parent: async () => ({}) } as never)) as { passkeysUrl: Promise<string | null> };
    expect(await out.passkeysUrl).toBe('https://server.example/passkeys/register?return=account');
  });

  it('falls back to the local default base when the env var is unset', async () => {
    const { load } = await import('./+page.server');
    const out = (await load({ locals: { token: 't', user: { id: 'u1' } }, parent: async () => ({}) } as never)) as { passkeysUrl: Promise<string | null> };
    expect(await out.passkeysUrl).toBe('http://localhost:4000/passkeys/register?return=account');
  });

  it('renders no link while registration is switched off', async () => {
    capabilities.mockResolvedValue(new Set(['node-signing']));
    const { load } = await import('./+page.server');
    const out = (await load({ locals: { token: 't', user: { id: 'u1' } }, parent: async () => ({}) } as never)) as { passkeysUrl: Promise<string | null> };
    expect(await out.passkeysUrl).toBeNull();
  });

  it('streams the link instead of blocking the page on a slow capabilities endpoint', async () => {
    // The loader must return before the capability answer resolves: a hung
    // endpoint (up to CAPABILITIES_DEADLINE_MS before failing closed) may
    // never hold the profile hostage. The promise is still derivable later.
    let answer: (caps: Set<string>) => void = () => {};
    capabilities.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { load } = await import('./+page.server');
    let settled: string | null | undefined;
    const out = (await load({ locals: { token: 't', user: { id: 'u1' } }, parent: async () => ({}) } as never)) as { passkeysUrl: Promise<string | null> };
    out.passkeysUrl.then((url) => { settled = url; });
    expect(settled).toBeUndefined(); // not resolved yet — and the page is already returned
    answer(new Set(['passkey-registration']));
    await expect(out.passkeysUrl).resolves.toBe('http://localhost:4000/passkeys/register?return=account');
  });
});

describe('account deleteAccount action: a passkey is asked for (portal#3312, hadron-server#7225)', () => {
  const ID = '01a28c77c33a734c903a63fce7611cf8';
  const LINK = `http://localhost:4000/confirmations/${ID}`;
  const refusal = (extensions: Record<string, unknown>) => ({ response: { errors: [{ message: 'server words', extensions }] }, request: {} });

  it('PASSKEY_CONFIRMATION_REQUIRED: shown as pending; the session stays, the cookie stays, nothing redirects', async () => {
    mockRequest.mockRejectedValueOnce(refusal({ code: 'PASSKEY_CONFIRMATION_REQUIRED', requestId: ID, ceremonyUrl: LINK }));
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const result = await actions.deleteAccount(ev);
    expect(result).toMatchObject({ deleteConfirmation: { kind: 'pending', ceremonyUrl: LINK } });
    expect(cookies.delete).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('server words');
    expect((result as { deleteError?: unknown }).deleteError).toBeUndefined();
  });

  it('PASSKEY_REGISTRATION_REQUIRED and ACT_CONFIRMATION_LIMIT keep the account and say what to do', async () => {
    const actions = await importActions();
    for (const [code, kind] of [['PASSKEY_REGISTRATION_REQUIRED', 'registration'], ['ACT_CONFIRMATION_LIMIT', 'limit'], ['PASSKEY_CONFIRMATION_REQUIRED', 'no-request']] as const) {
      mockRequest.mockRejectedValueOnce(refusal({ code }));
      const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
      expect(await actions.deleteAccount(ev)).toMatchObject({ deleteConfirmation: { kind } });
      expect(cookies.delete).not.toHaveBeenCalled();
    }
  });

  it.each(['IMPERSONATION', 'RUN', 'WORKER_SESSION', 'APP_KEY'] as const)('PASSKEY_CONFIRMATION_UNAVAILABLE (%s) keeps the account, says why, and offers no ceremony (portal#3503)', async (reason) => {
    mockRequest.mockRejectedValueOnce(refusal({ code: 'PASSKEY_CONFIRMATION_UNAVAILABLE', reason }));
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const result = await actions.deleteAccount(ev);
    expect(result).toMatchObject({ deleteConfirmation: { kind: 'unavailable', reason } });
    expect(cookies.delete).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('confirmations');
    expect((result as { deleteError?: unknown }).deleteError).toBeUndefined();
  });

  it('the sole-owner refusal is unchanged', async () => {
    mockRequest.mockRejectedValueOnce(refusal({ code: 'SOLE_ORG_OWNER' }));
    const actions = await importActions();
    const { ev } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const result = await actions.deleteAccount(ev);
    expect(result).toMatchObject({ status: 409 });
    // hadron-server#7225 at 8e9bfc05 answers this before staging: no passkey step is shown.
    expect(JSON.stringify(result)).not.toContain('deleteConfirmation');
  });
});

// portal#3766 (amalit-server#9719 / #9724, hrn:node:hadronmemory.com:specs:cor:aut:020:03): with both passkey switches on, a person with no live passkey who deletes
// their own account on a fresh sign-in is deleted IN the call: `deleteUser` answers `true`, nothing is staged, and nobody is asked to
// register a passkey. The portal holds no switch and no passkey count, so the action must treat that answer as any direct success.
describe('account deleteAccount action: the server deletes a person with no passkey in the call (portal#3766)', () => {
  it('clears the session cookie and goes to /goodbye, with no passkey step in what it throws', async () => {
    mockRequest.mockResolvedValueOnce({ deleteUser: true });
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const thrown = await Promise.resolve(actions.deleteAccount(ev)).catch((e: unknown) => e);
    expect(thrown).toMatchObject({ status: 303, location: '/goodbye' });
    expect(JSON.stringify(thrown)).not.toContain('deleteConfirmation');
    expect(JSON.stringify(thrown)).not.toContain('registration');
    expect(cookies.delete).toHaveBeenCalledTimes(1);
    expect(cookies.delete).toHaveBeenCalledWith('hadron_token', { path: '/' });
  });

  it('asks the server once, with no passkey argument, and never reads a passkey or register link first', async () => {
    mockRequest.mockResolvedValueOnce({ deleteUser: true });
    const actions = await importActions();
    const { ev } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    await Promise.resolve(actions.deleteAccount(ev)).catch(() => {});
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest.mock.calls[0]).toHaveLength(1);
    expect(String(mockRequest.mock.calls[0][0])).toContain('deleteUser');
  });

  it('keeps the "Register a passkey first" notice for the refusal that still uses it, so the direct path does not replace it', async () => {
    mockRequest.mockRejectedValueOnce({ response: { errors: [{ message: 'server words', extensions: { code: 'PASSKEY_REGISTRATION_REQUIRED' } }] }, request: {} });
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    expect(await actions.deleteAccount(ev)).toMatchObject({ deleteConfirmation: { kind: 'registration' } });
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('a typed confirmation that does not match asks the server nothing', async () => {
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'delete me' } });
    expect(await actions.deleteAccount(ev)).toMatchObject({ status: 400 });
    expect(mockRequest).not.toHaveBeenCalled();
    expect(cookies.delete).not.toHaveBeenCalled();
  });
});

// portal#3791 (amalit-server#9754): `deleteUser` for one's own account, with the passkey switches on, answers the retryable code
// PASSKEY_STATE_CHANGED when a passkey that stopped the deletion was revoked again before the person could be asked for it. Nothing is
// deleted or staged, so the same call sent again is judged afresh. The action sends it ONCE more, and never retries anything else: this
// is a destructive call.
describe('account deleteAccount action: PASSKEY_STATE_CHANGED is retried once (portal#3791)', () => {
  const refusal = (code: string, extra: Record<string, unknown> = {}) => ({ response: { errors: [{ message: 'server words', extensions: { code, ...extra } }] }, request: {} });
  const changed = () => refusal('PASSKEY_STATE_CHANGED');
  const send = async () => {
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const out = await Promise.resolve(actions.deleteAccount(ev)).catch((e: unknown) => e);
    return { out, cookies };
  };

  it('answers the code once, then succeeds: the same request goes again, the cookie is cleared, and the person lands on /goodbye', async () => {
    mockRequest.mockRejectedValueOnce(changed()).mockResolvedValueOnce({ deleteUser: true });
    const { out, cookies } = await send();
    expect(out).toMatchObject({ status: 303, location: '/goodbye' });
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(mockRequest.mock.calls[1]).toEqual(mockRequest.mock.calls[0]);
    expect(cookies.delete).toHaveBeenCalledTimes(1);
  });

  it('answers the code twice: a plain try-again notice, the account stays, the cookie stays, and no third request is sent', async () => {
    mockRequest.mockRejectedValueOnce(changed()).mockRejectedValueOnce(changed());
    const { out, cookies } = await send();
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ status: 409, data: { deleteError: expect.stringContaining('Try again') } });
    expect(JSON.stringify(out)).not.toContain('server words');
    expect(JSON.stringify(out)).not.toContain('deleteConfirmation');
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('the notice is plain: a plain verb, no parenthesised instruction', async () => {
    mockRequest.mockRejectedValueOnce(changed()).mockRejectedValueOnce(changed());
    const { out } = await send();
    const text = (out as { data: { deleteError: string } }).data.deleteError;
    expect(text).not.toMatch(/[()]/);
    expect(text.length).toBeLessThan(200);
  });

  it('a success is never sent twice', async () => {
    mockRequest.mockResolvedValueOnce({ deleteUser: true });
    await send();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it.each(['INTERNAL_SERVER_ERROR', 'SOLE_ORG_OWNER', 'PASSKEY_CONFIRMATION_REQUIRED', 'PASSKEY_REGISTRATION_REQUIRED', 'FRESH_SIGN_IN_REQUIRED', 'IMPERSONATION_READ_ONLY', 'ACT_CONFIRMATION_LIMIT'])('%s is never retried', async (code) => {
    mockRequest.mockRejectedValue(refusal(code));
    await send();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('a first refusal that is not the code, however it reads, is shown as today and sends nothing more', async () => {
    mockRequest.mockRejectedValue(new Error('network down'));
    const { out, cookies } = await send();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ status: 500 });
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('the retry that meets another refusal shows that refusal as today, and does not retry again', async () => {
    mockRequest.mockRejectedValueOnce(changed()).mockRejectedValue(refusal('SOLE_ORG_OWNER'));
    const { out, cookies } = await send();
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ status: 409 });
    expect(JSON.stringify(out)).not.toContain('Try again');
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('the retry that is asked for a passkey keeps the account and shows the passkey step', async () => {
    mockRequest.mockRejectedValueOnce(changed()).mockRejectedValueOnce(refusal('PASSKEY_CONFIRMATION_REQUIRED'));
    const { out, cookies } = await send();
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ deleteConfirmation: { kind: 'no-request' } });
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('the retry that meets an older sign-in sends the person to sign in again, as the first call would', async () => {
    mockRequest.mockRejectedValueOnce(changed()).mockRejectedValueOnce(refusal('FRESH_SIGN_IN_REQUIRED'));
    const { out, cookies } = await send();
    expect(out).toMatchObject({ status: 303 });
    expect((out as { location: string }).location).not.toBe('/goodbye');
    expect(cookies.delete).not.toHaveBeenCalled();
  });
});

// portal#3795 (amalit-cli#4749's twin): the resend fires only when PASSKEY_STATE_CHANGED is the WHOLE answer: exactly one error, no
// other error, no partial data. A destructive call is not re-sent on an answer that also says something else.
describe('account deleteAccount action: the retry needs the code alone (portal#3795)', () => {
  const err = (codes: string[], data?: unknown) => ({ response: { errors: codes.map((code) => ({ message: 'server words', extensions: { code } })), ...(data === undefined ? {} : { data }) }, request: {} });
  const send = async () => {
    const actions = await importActions();
    const { ev, cookies } = deleteActionEv({ fields: { confirm: 'DELETE' } });
    const out = await Promise.resolve(actions.deleteAccount(ev)).catch((e: unknown) => e);
    return { out, cookies };
  };

  it('the code alone is retried once, and a success on the retry deletes', async () => {
    mockRequest.mockRejectedValueOnce(err(['PASSKEY_STATE_CHANGED'])).mockResolvedValueOnce({ deleteUser: true });
    const { out, cookies } = await send();
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ status: 303, location: '/goodbye' });
    expect(cookies.delete).toHaveBeenCalledTimes(1);
  });

  it('the code first and another error second is not retried, and is shown as an error, not as the try-again notice', async () => {
    mockRequest.mockRejectedValue(err(['PASSKEY_STATE_CHANGED', 'SOMETHING_ELSE']));
    const { out, cookies } = await send();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(out).toMatchObject({ status: 500 });
    expect(JSON.stringify(out)).not.toContain('Try again');
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('another error first and the code second is not retried either', async () => {
    mockRequest.mockRejectedValue(err(['SOMETHING_ELSE', 'PASSKEY_STATE_CHANGED']));
    await send();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('the code with partial data is not retried', async () => {
    mockRequest.mockRejectedValue(err(['PASSKEY_STATE_CHANGED'], { deleteUser: true }));
    await send();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('the code with an empty data object (null fields) still counts as the code alone', async () => {
    mockRequest.mockRejectedValueOnce(err(['PASSKEY_STATE_CHANGED'], { deleteUser: null })).mockResolvedValueOnce({ deleteUser: true });
    await send();
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it('the code twice is reported with the try-again notice, and no third request goes out', async () => {
    mockRequest.mockRejectedValue(err(['PASSKEY_STATE_CHANGED']));
    const { out, cookies } = await send();
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ status: 409, data: { deleteError: expect.stringContaining('Try again') } });
    expect(cookies.delete).not.toHaveBeenCalled();
  });

  it('a second answer that carries the code and another error is handled as a first call would, not as the notice', async () => {
    mockRequest.mockRejectedValueOnce(err(['PASSKEY_STATE_CHANGED'])).mockRejectedValueOnce(err(['PASSKEY_STATE_CHANGED', 'SOMETHING_ELSE']));
    const { out } = await send();
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(out)).not.toContain('Try again');
  });
});

