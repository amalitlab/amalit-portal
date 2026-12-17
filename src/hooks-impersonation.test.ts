import { describe, it, expect, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';

vi.mock('$app/environment', () => import('$lib/test/stubs/app-environment-ssr'));
// Kit's `sequence` reads a request store that only exists inside a running
// app. Compose the handles the same way (first wraps the rest), as
// hooks-csp.test.ts does, so the real exported `handle` runs.
vi.mock('@sveltejs/kit/hooks', () => ({
  sequence:
    (...hs: Array<(i: any) => Promise<Response>>) =>
    ({ event, resolve }: { event: unknown; resolve: (e: unknown) => Promise<Response> }) =>
      hs.reduceRight<(e: unknown) => Promise<Response>>(
        (next, h) => (e) => h({ event: e, resolve: next }),
        resolve,
      )(event),
}));

import { handle } from './hooks.server';

// #3422: platform-admin exceptions in the pages (the members page among them)
// rely on an impersonated session having no roles (hrn:node:hadronmemory.com:specs:cor:acl:100:03).
const exp = Math.floor(Date.now() / 1000) + 3600;

/** An unsigned token: the hook only decodes the claims. */
const jwt = (claims: Record<string, unknown>) =>
  `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;

const adminToken = jwt({ sub: 'admin-1', roles: ['PLATFORM_ADMIN'], exp });
// The impersonation token claims a role too, so a pass-through from either token shows.
const impersonationToken = jwt({
  sub: 'target-1',
  roles: ['PLATFORM_ADMIN'],
  imp: { sid: 'sid-1', act: 'admin-1', org: 'org-1' },
  exp,
});

async function localsFor(cookies: Record<string, string>): Promise<App.Locals> {
  const url = new URL('https://portal.synthetic.test/app/dashboard');
  const event = {
    url,
    request: new Request(url, { method: 'GET' }),
    cookies: { get: (name: string) => cookies[name], delete: () => {}, serialize: () => '' },
    locals: {},
  } as unknown as RequestEvent;
  await handle({ event, resolve: async () => new Response('ok') });
  return event.locals;
}

describe('platform roles in the handle sequence (#3422)', () => {
  it('keeps the roles of an ordinary admin session', async () => {
    const locals = await localsFor({ hadron_token: adminToken });
    expect(locals.user?.roles).toEqual(['PLATFORM_ADMIN']);
  });

  it('gives an impersonated session no roles, whatever either token claims', async () => {
    const locals = await localsFor({ hadron_token: adminToken, hadron_impersonation: impersonationToken });
    expect(locals.impersonation?.sessionId).toBe('sid-1');
    expect(locals.user?.id).toBe('target-1');
    expect(locals.user?.roles).toEqual([]);
  });
});
