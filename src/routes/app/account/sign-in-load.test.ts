/** amalit-portal#3700: the account loader reads the person's own sign-ins, and a failed or unserved read shows no section. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const source: { read: (...a: unknown[]) => unknown } = { read: vi.fn() };
const spy = () => source.read as ReturnType<typeof vi.fn>;
vi.mock('$lib/server/sign-in-source', () => ({ signInSource: () => source }));
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: async () => ({ me: { id: 'u1', name: 'Ada', email: 'ada@example.test', handle: 'ada' } }) }) }));
vi.mock('$lib/server/signing-capability', () => ({ deploymentCapabilities: async () => new Set<string>() }));
beforeEach(() => { source.read = vi.fn(); });

const load = async (locals: Record<string, unknown> = { token: 'tok', user: { id: 'u1' } }, query = '') =>
  (await import('./+page.server')).load({ locals, url: new URL(`http://x/app/account${query}`), parent: async () => ({}) } as never) as Promise<{ signIns: unknown; signInResult: unknown; signInProvider: unknown }>;
const MINE = { signIns: [], hasEmail: true, connectable: ['GOOGLE'] };

describe('account load: sign-in providers', () => {
  it('returns what the server read gives, asked with the session token', async () => {
    spy().mockResolvedValue(MINE);
    expect((await load()).signIns).toEqual(MINE);
    expect(spy()).toHaveBeenCalledWith('tok');
  });
  it('a read that is not served gives no section', async () => {
    spy().mockResolvedValue(null);
    expect((await load()).signIns).toBeNull();
  });
  const failures: Record<string, () => unknown> = {
    rejects: () => Promise.reject(new Error('boom')),
    'throws before it returns': () => { throw new Error('boom'); },
  };
  for (const name of Object.keys(failures)) {
    it(`a read that ${name} gives no section, says so in the log, and does not fail the page`, async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      source.read = failures[name];
      try {
        expect((await load()).signIns).toBeNull();
        expect(log.mock.calls.filter((c) => String(c[0]).includes('sign-in providers read failed'))).toHaveLength(1);
      } finally { log.mockRestore(); }
    });
  }
  it('reads the result from `signIn` and the provider from `provider`, as the server page sends them', async () => {
    spy().mockResolvedValue(MINE);
    const r = await load(undefined, '?signIn=provider_account_taken&provider=google');
    expect([r.signInResult, r.signInProvider]).toEqual(['provider_account_taken', 'GOOGLE']);
  });
  it('the old lower-case `signin` is not read, and a provider that is not one of the three is none', async () => {
    spy().mockResolvedValue(MINE);
    const r = await load(undefined, '?signin=connected&signIn=failed&provider=gitlab');
    expect([r.signInResult, r.signInProvider]).toEqual(['failed', null]);
  });
});
