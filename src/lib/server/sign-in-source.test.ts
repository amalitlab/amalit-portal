/** amalit-portal#3700: the stub answers in development only; the live source is not served yet and answers nothing. */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
const source = async (dev: boolean, scenario?: string) => {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', dev ? 'development' : 'production');
  if (scenario) vi.stubEnv('SIGN_IN_STUB', scenario); else vi.stubEnv('SIGN_IN_STUB', '');
  return (await import('./sign-in-source')).signInSource();
};

describe('signInSource', () => {
  it('answers nothing when no scenario is named', async () => {
    expect(await (await source(true)).read('t')).toBeNull();
  });
  it('answers the named scenario in development', async () => {
    const mine = await (await source(true, 'last-way')).read('t');
    expect(mine!.signIns[0]).toMatchObject({ provider: 'GOOGLE', canDisconnect: false });
    expect(mine!.signIns[0].disconnectBlockedReason).toMatch(/only way/i);
  });
  it('never answers in a production build, whatever the variable says', async () => {
    expect(await (await source(false, 'list')).read('t')).toBeNull();
  });
  it('an unknown scenario name answers nothing', async () => {
    expect(await (await source(true, 'nonsense')).read('t')).toBeNull();
  });
});
