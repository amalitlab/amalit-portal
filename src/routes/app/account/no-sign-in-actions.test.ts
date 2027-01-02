/** amalit-portal#3700, ruling A: the portal has no connect or disconnect action, and the loader reads the return result through a closed set. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('$lib/server/sign-in-source', () => ({ signInSource: () => ({ read: async () => null }) }));
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: async () => ({ me: { id: 'u1', name: 'Ada', email: 'a@example.test', handle: 'ada' } }) }) }));
vi.mock('$lib/server/signing-capability', () => ({ deploymentCapabilities: async () => new Set<string>() }));

const load = async (search: string) =>
  (await import('./+page.server')).load({ locals: { token: 't', user: { id: 'u1' } }, url: new URL(`http://x/app/account${search}`), parent: async () => ({}) } as never) as Promise<Record<string, unknown>>;

describe('account page server', () => {
  it('has no connect or disconnect action: the server pages do the act', async () => {
    const names = Object.keys((await import('./+page.server')).actions);
    // portal#3833: stopping a pending removal only KEEPS a sign-in; it is the one sign-in action, and it is named here so no other slips in.
    expect(names.filter((n) => /connect|signin|sign-in/i.test(n) && n !== 'stopSignInRemoval')).toEqual([]);
    expect(names).toContain('stopSignInRemoval');
  });
  it('reads the returned result through the closed set', async () => {
    expect((await load('?signIn=provider_account_taken')).signInResult).toBe('provider_account_taken');
    expect((await load('?signIn=disconnected')).signInResult).toBe('disconnected');
    expect((await load('')).signInResult).toBeNull();
  });
  it('an unknown result is "unknown" and the raw value never reaches the page', async () => {
    const d = await load('?signIn=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
    expect(d.signInResult).toBe('unknown');
    expect(JSON.stringify(d)).not.toContain('script');
  });
});
