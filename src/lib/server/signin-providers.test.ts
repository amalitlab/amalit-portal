/**
 * portal#3457 — the sign-in providers a page offers come from `GET /capabilities`
 * (hadron-server#7190/#7192: `signin-google`, `signin-apple`, `signin-github`; a
 * provider that is not configured is absent, never `false`).
 *
 * The decision pinned here: a FAILED read shows today's buttons (all three),
 * because `deploymentCapabilities()` fails closed to "every switch off", and on
 * the sign-in page that would hide every button and could strand a user. The
 * server's 503 still guards an unconfigured provider. A SUCCESSFUL answer that
 * lists none is different: that is the server saying none, and it shows none.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRead = vi.fn();
vi.mock('$lib/server/signing-capability', () => ({ deploymentCapabilitiesRead: mockRead }));

beforeEach(() => {
  mockRead.mockReset();
});

const answered = (...tokens: string[]) => mockRead.mockResolvedValue({ capabilities: new Set(tokens), ok: true });
const failed = () => mockRead.mockResolvedValue({ capabilities: new Set<string>(), ok: false });

describe('signInProviders', () => {
  it('lists only Google when the server lists only signin-google (the micromentor.org server)', async () => {
    answered('signin-google');
    const { signInProviders } = await import('./signin-providers');
    expect(await signInProviders()).toEqual({ google: true, apple: false, github: false });
  });

  it('lists all three when all three are listed', async () => {
    answered('signin-google', 'signin-apple', 'signin-github');
    const { signInProviders } = await import('./signin-providers');
    expect(await signInProviders()).toEqual({ google: true, apple: true, github: true });
  });

  it('ignores unrelated switch tokens', async () => {
    answered('node-signing', 'signin-github');
    const { signInProviders } = await import('./signin-providers');
    expect(await signInProviders()).toEqual({ google: false, apple: false, github: true });
  });

  it('a successful answer listing none shows none (the server said none)', async () => {
    answered('node-signing');
    const { signInProviders } = await import('./signin-providers');
    expect(await signInProviders()).toEqual({ google: false, apple: false, github: false });
  });

  it('a failed read shows all three, as the page did before this gate', async () => {
    failed();
    const { signInProviders } = await import('./signin-providers');
    expect(await signInProviders()).toEqual({ google: true, apple: true, github: true });
  });
});

describe('hasAnyProvider / offeredProviderNames', () => {
  it('hasAnyProvider is false only when none is offered', async () => {
    const { hasAnyProvider } = await import('$lib/signin-providers');
    expect(hasAnyProvider({ google: false, apple: false, github: false })).toBe(false);
    expect(hasAnyProvider({ google: false, apple: false, github: true })).toBe(true);
    expect(hasAnyProvider({ google: false, apple: true, github: false }, ['google', 'github'])).toBe(false);
  });

  it('names the offered providers in button order, limited to the buttons a page has', async () => {
    const { offeredProviderNames } = await import('$lib/signin-providers');
    const all = { google: true, apple: true, github: true };
    expect(offeredProviderNames(all)).toEqual(['Google', 'Apple', 'GitHub']);
    expect(offeredProviderNames(all, ['google', 'github'])).toEqual(['Google', 'GitHub']);
    expect(offeredProviderNames({ google: true, apple: false, github: false })).toEqual(['Google']);
  });
});
