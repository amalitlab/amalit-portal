import { redirect as kitRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectDistinctFormIds } from '$lib/test/expectDistinctFormIds';
import { Kind, parse, type SelectionSetNode } from 'graphql';
import { ACCEPT_INVITATION_MUTATION, INVITATION_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
const mockStartBoundMagicLink = vi.fn();

vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: mockRequest }),
}));

vi.mock('$lib/server/emailLogin', () => ({
  emailLoginErrorStatus: (status: number) => (
    Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500
  ),
  startBoundMagicLink: mockStartBoundMagicLink,
}));

const fakeInvitation = {
  organization: { name: 'Acme' },
  sender: { name: 'Ada', githubUsername: 'ada-dev' },
  memberRole: 'READER',
  name: 'Grace',
  expiresAt: '2099-01-01T00:00:00.000Z',
  activationCount: 0,
  maxActivations: 1,
};

vi.mock('$lib/server/signin-providers', () => ({
  signInProviders: async () => ({ google: true, apple: false, github: false }),
}));

beforeEach(() => {
  mockRequest.mockReset();
  mockStartBoundMagicLink.mockReset();
});

async function importMod() {
  return import('./+page.server');
}

function loadEvent(opts: { token?: string; user?: unknown; authToken?: string; setHeaders?: (h: Record<string, string>) => void } = {}) {
  return {
    params: { token: opts.token ?? 'invite-token' },
    locals: { user: opts.user ?? null, token: opts.authToken },
    setHeaders: opts.setHeaders ?? (() => {}),
  } as unknown as Parameters<Awaited<ReturnType<typeof importMod>>['load']>[0];
}

function actionEvent(
  fields: Record<string, string>,
  opts: { token?: string; user?: unknown; authToken?: string } = {},
) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return {
    params: { token: opts.token ?? 'invite-token' },
    locals: { user: opts.user ?? null, token: opts.authToken },
    cookies: { set: vi.fn() },
    request: { formData: async () => fd },
  } as unknown as Parameters<Awaited<ReturnType<typeof importMod>>['actions']['sendEmail']>[0];
}

function superFormFrom(result: unknown) {
  return (result as {
    data?: { form?: { data?: Record<string, string>; errors?: Record<string, string[]>; message?: unknown; valid?: boolean } };
    form?: { data?: Record<string, string>; errors?: Record<string, string[]>; message?: unknown; valid?: boolean };
  } | undefined)?.data?.form ?? (result as {
    form?: { data?: Record<string, string>; errors?: Record<string, string[]>; message?: unknown; valid?: boolean };
  } | undefined)?.form;
}

function fieldError(result: unknown, field: string): string | undefined {
  return superFormFrom(result)?.errors?.[field]?.[0];
}

async function runSendEmail(fields: Record<string, string>) {
  const { actions } = await importMod();
  return actions.sendEmail(actionEvent(fields));
}

describe('invite load()', () => {
  it('loads the invitation and seeds the email form without initial errors', async () => {
    mockRequest.mockResolvedValueOnce({ invitation: fakeInvitation });

    const { load } = await importMod();
    const result = await load(loadEvent({ user: { id: 'user-1' }, authToken: 'test-token' }));

    expectDistinctFormIds(result, 2);
    expect(mockRequest).toHaveBeenCalledWith(INVITATION_QUERY, { slug: 'invite-token' });
    expect(result).toMatchObject({ invitation: fakeInvitation, isSignedIn: true, slug: 'invite-token' });
    expect((result as { form: { data: Record<string, string>; errors: Record<string, string[]> } }).form.data).toEqual({
      _kind: 'sendEmail',
      email: '',
    });
    expect((result as { acceptForm: { data: Record<string, string>; errors: Record<string, string[]> } }).acceptForm.data).toEqual({
      _kind: 'acceptInvitation',
    });
    expect((result as { form: { errors: Record<string, string[]> } }).form.errors).toEqual({});
    expect((result as { acceptForm: { errors: Record<string, string[]> } }).acceptForm.errors).toEqual({});
  });

  it('returns a null invitation when the lookup fails', async () => {
    mockRequest.mockRejectedValueOnce(new Error('not found'));

    const { load } = await importMod();
    const result = await load(loadEvent());

    expect(result).toMatchObject({ invitation: null, isSignedIn: false, slug: 'invite-token' });
  });

  it('says the lookup was refused for too many requests, with the wait, and still returns no invitation (portal#3743)', async () => {
    mockRequest.mockRejectedValueOnce(
      Object.assign(new Error('refused'), { response: { errors: [{ message: 'Too many', extensions: { code: 'RATE_LIMITED', retryAfterSeconds: 700 } }] } }),
    );

    const { load } = await importMod();
    const result = await load(loadEvent());

    expect(result).toMatchObject({
      invitation: null,
      rateLimited: 'Too many tries from your connection. Please try again in 12 minutes.',
    });
  });

  it('the refusal is sent with cache-control no-store, and still as data (portal#3745)', async () => {
    mockRequest.mockRejectedValueOnce(
      Object.assign(new Error('refused'), { response: { errors: [{ message: 'Too many', extensions: { code: 'RATE_LIMITED', retryAfterSeconds: 60 } }] } }),
    );
    const setHeaders = vi.fn();

    const { load } = await importMod();
    const result = await load(loadEvent({ setHeaders }));

    expect(setHeaders).toHaveBeenCalledTimes(1);
    expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'no-store' });
    expect(result).toMatchObject({ invitation: null, rateLimited: expect.any(String) });
  });

  it('a found invitation and a plain not-found set no cache header (portal#3745)', async () => {
    const setHeaders = vi.fn();
    const { load } = await importMod();

    mockRequest.mockResolvedValueOnce({ invitation: fakeInvitation });
    await load(loadEvent({ setHeaders }));
    mockRequest.mockRejectedValueOnce(new Error('not found'));
    await load(loadEvent({ setHeaders }));

    expect(setHeaders).not.toHaveBeenCalled();
  });

  it('any other failed lookup has no rate-limit text (portal#3743)', async () => {
    mockRequest.mockRejectedValueOnce(new Error('not found'));

    const { load } = await importMod();
    const result = await load(loadEvent());

    expect(result).toMatchObject({ invitation: null, rateLimited: null });
  });

  it('carries the providers the capabilities read reports (portal#3457)', async () => {
    mockRequest.mockResolvedValueOnce({ invitation: fakeInvitation });
    const { load } = await importMod();
    const result = await load(loadEvent());
    expect((result as { providers: unknown }).providers).toEqual({ google: true, apple: false, github: false });
  });
});

describe('invite sendEmail action Turnstile token (#1470)', () => {
  it('forwards the widget token from the raw form data', async () => {
    mockStartBoundMagicLink.mockResolvedValueOnce({ ok: true });
    await runSendEmail({ email: 'ada@example.test', 'cf-turnstile-response': 'tok-1' });
    expect(mockStartBoundMagicLink).toHaveBeenCalledWith(
      expect.anything(), 'ada@example.test', '/invite/invite-token', 'tok-1',
    );
  });

  it('sends no token when the field is absent', async () => {
    mockStartBoundMagicLink.mockResolvedValueOnce({ ok: true });
    await runSendEmail({ email: 'ada@example.test' });
    expect(mockStartBoundMagicLink.mock.calls[0][3]).toBeUndefined();
  });

  it('returns a refused bot check as a message with the server status', async () => {
    mockStartBoundMagicLink.mockResolvedValueOnce({ ok: false, status: 503, error: 'Sign-in is temporarily unavailable. Please try again later.' });
    const result = await runSendEmail({ email: 'ada@example.test', 'cf-turnstile-response': 't' });
    expect(result).toMatchObject({ status: 503 });
  });
});

/** What the helper throws: kit's own redirect. */
function redirect(status: 303): unknown {
  try {
    kitRedirect(status, 'https://api.example.test/auth/email/code');
  } catch (e) {
    return e;
  }
}

describe('invite sendEmail action', () => {
  // The helper throws a redirect for the store reviewers' address; swallowing it would say "check your email".
  it('lets the redirect to the code page through', async () => {
    mockStartBoundMagicLink.mockRejectedValueOnce(redirect(303));
    await expect(runSendEmail({ email: 'review@example.test' })).rejects.toMatchObject({ status: 303, location: 'https://api.example.test/auth/email/code' });
  });

  it('rejects an empty email before starting the magic-link flow', async () => {
    const result = await runSendEmail({ email: '' });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'email')).toBe('Email is required.');
    expect(mockStartBoundMagicLink).not.toHaveBeenCalled();
  });

  it('rejects an omitted email before starting the magic-link flow', async () => {
    const result = await runSendEmail({});

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'email')).toBe('Email is required.');
    expect(mockStartBoundMagicLink).not.toHaveBeenCalled();
  });

  it('rejects an invalid email before starting the magic-link flow', async () => {
    const result = await runSendEmail({ email: 'not-an-email' });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, 'email')).toBe('Enter a valid email address.');
    expect(mockStartBoundMagicLink).not.toHaveBeenCalled();
  });

  it('starts a bound magic-link flow with trimmed email and invite redirect', async () => {
    mockStartBoundMagicLink.mockResolvedValueOnce({ ok: true });

    const result = await runSendEmail({ email: '  ada@example.test  ' });

    expect(superFormFrom(result)?.valid).toBe(true);
    expect(superFormFrom(result)?.message).toEqual({
      type: 'success',
      text: 'Check your inbox — we sent you a sign-in link.',
    });
    expect(mockStartBoundMagicLink).toHaveBeenCalledWith(expect.anything(), 'ada@example.test', '/invite/invite-token', undefined);
  });

  it('returns magic-link failures as Superforms messages', async () => {
    mockStartBoundMagicLink.mockResolvedValueOnce({ ok: false, status: 502, error: 'Could not reach the server.' });

    const result = await runSendEmail({ email: 'ada@example.test' });

    expect(result).toMatchObject({ status: 502 });
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'Could not reach the server.' });
  });

  it('passes through upstream 4xx and 5xx magic-link failure statuses', async () => {
    mockStartBoundMagicLink.mockResolvedValueOnce({ ok: false, status: 503, error: 'Temporarily unavailable.' });

    const result = await runSendEmail({ email: 'ada@example.test' });

    expect(result).toMatchObject({ status: 503 });
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'Temporarily unavailable.' });
  });

  it('falls back to 500 for non-error magic-link failure statuses', async () => {
    mockStartBoundMagicLink.mockResolvedValueOnce({ ok: false, status: 302, error: 'Unexpected redirect.' });

    const result = await runSendEmail({ email: 'ada@example.test' });

    expect(result).toMatchObject({ status: 500 });
    expect(superFormFrom(result)?.message).toEqual({ type: 'error', text: 'Unexpected redirect.' });
  });

  it('rejects a tampered form discriminator before starting the magic-link flow', async () => {
    const result = await runSendEmail({ _kind: 'acceptInvitation', email: 'ada@example.test' });

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, '_kind')).toBeTruthy();
    expect(mockStartBoundMagicLink).not.toHaveBeenCalled();
  });
});

describe('invite accept action', () => {
  it('requires a signed-in user before accepting the invitation', async () => {
    const { actions } = await importMod();
    const result = await actions.accept(actionEvent({}));

    expect(result).toMatchObject({ status: 401 });
    expect(superFormFrom(result)?.message).toEqual({
      type: 'error',
      text: 'You must be signed in to accept this invitation',
    });
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('rejects a tampered form discriminator before accepting the invitation', async () => {
    const { actions } = await importMod();
    const result = await actions.accept(actionEvent({ _kind: 'sendEmail' }, { user: { id: 'user-1' }, authToken: 'test-token' }));

    expect(result).toMatchObject({ status: 400 });
    expect(fieldError(result, '_kind')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('accepts the invitation for a signed-in user', async () => {
    mockRequest.mockResolvedValueOnce({ acceptInvitation: true });

    const { actions } = await importMod();
    await expect(
      actions.accept(actionEvent({}, { user: { id: 'user-1' }, authToken: 'test-token' })),
    ).rejects.toMatchObject({ status: 303, location: '/app/dashboard' });
    expect(mockRequest).toHaveBeenCalledWith(ACCEPT_INVITATION_MUTATION, { slug: 'invite-token' });
  });
});

describe('INVITATION_QUERY selects only what the invite page renders (hadron-server#1523 P1-c)', () => {
  /**
   * Every selected field as a PATH from the operation root (`invitation.sender.name`),
   * from the parsed document. Paths, not bare names: `sender.name` is allowed and
   * the invitee's own top-level `name` is not, and a flat name set can't tell
   * them apart (#977 Codex P2).
   */
  function selectedPaths(): string[] {
    const paths: string[] = [];
    const walk = (set: SelectionSetNode | undefined, prefix: string) => {
      for (const sel of set?.selections ?? []) {
        if (sel.kind !== Kind.FIELD) throw new Error(`unexpected ${sel.kind} in INVITATION_QUERY`);
        const path = prefix ? `${prefix}.${sel.name.value}` : sel.name.value;
        paths.push(path);
        walk(sel.selectionSet, path);
      }
    };
    for (const def of parse(INVITATION_QUERY).definitions) {
      if (def.kind === Kind.OPERATION_DEFINITION) walk(def.selectionSet, '');
    }
    return paths.sort();
  }

  it('selects exactly the fields the page renders, at the level it renders them', () => {
    expect(selectedPaths()).toEqual(
      [
        'invitation',
        'invitation.activationCount',
        'invitation.expiresAt',
        'invitation.maxActivations',
        'invitation.memberRole',
        'invitation.organization',
        'invitation.organization.name',
        'invitation.sender',
        'invitation.sender.githubUsername',
        'invitation.sender.name',
      ].sort(),
    );
  });

  it('would catch the invitee\'s own identity coming back at the top level', () => {
    const paths = selectedPaths();
    for (const leak of ['invitation.name', 'invitation.email', 'invitation.githubUsername', 'invitation.id', 'invitation.slug']) {
      expect(paths, leak).not.toContain(leak);
    }
  });
});
