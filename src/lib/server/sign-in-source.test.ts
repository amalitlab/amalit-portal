/** amalit-portal#3700, #3702: the stub answers in development only; otherwise the live source reads the server. */
import { afterEach, describe, expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/api', () => ({ gqlClient: (token: string) => ({ request: (...a: unknown[]) => request(token, ...a) }) }));

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); request.mockReset(); });
const source = async (dev: boolean, scenario?: string) => {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', dev ? 'development' : 'production');
  if (scenario) vi.stubEnv('SIGN_IN_STUB', scenario); else vi.stubEnv('SIGN_IN_STUB', '');
  return (await import('./sign-in-source')).signInSource();
};

describe('signInSource', () => {
  it('with no scenario named, the live read answers (the stub does not)', async () => {
    request.mockResolvedValue({ mySignIns: { signIns: [], hasEmail: true, connectable: [] }, serverInfo: { signInPages: [] } });
    expect(await (await source(true)).read('t')).toMatchObject({ signIns: [], hasEmail: true });
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('answers the named scenario in development', async () => {
    const mine = await (await source(true, 'last-way')).read('t');
    expect(mine!.signIns[0]).toMatchObject({ provider: 'GOOGLE', canDisconnect: false });
    expect(mine!.signIns[0].disconnectBlockedReason).toMatch(/only way/i);
  });
  it('never answers the stub in a production build, whatever the variable says: the live read answers', async () => {
    request.mockResolvedValue({ mySignIns: { signIns: [], hasEmail: false, connectable: [] }, serverInfo: { signInPages: [] } });
    expect(await (await source(false, 'list')).read('t')).toMatchObject({ signIns: [], hasEmail: false });
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('an unknown scenario name is the live read, not a stub', async () => {
    request.mockResolvedValue({ mySignIns: { signIns: [], hasEmail: false, connectable: [] }, serverInfo: { signInPages: [] } });
    await (await source(true, 'nonsense')).read('t');
    expect(request).toHaveBeenCalledTimes(1);
  });
});

/** amalit-portal#3702: the live source reads `mySignIns` and `serverInfo.signInPages` in one request, as the signed-in person. */
describe('the live source', () => {
  const live = async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SIGN_IN_STUB', '');
    return (await import('./sign-in-source')).signInSource();
  };
  const ANSWER = {
    mySignIns: { signIns: [{ provider: 'GOOGLE', addedAt: '2026-11-02T10:00:00Z', canDisconnect: true, disconnectBlockedReason: null }], hasEmail: true, connectable: ['APPLE', 'GITHUB'] },
    serverInfo: { signInPages: [
      { provider: 'GOOGLE', connectUrl: null, disconnectUrl: 'https://s.test/d/google' },
      { provider: 'APPLE', connectUrl: 'https://s.test/c/apple', disconnectUrl: 'https://s.test/d/apple' },
      { provider: 'GITHUB', connectUrl: null, disconnectUrl: 'https://s.test/d/github' },
    ] },
  };

  it('asks once, with the session token, for the sign-ins and the page addresses', async () => {
    request.mockResolvedValue(ANSWER);
    await (await live()).read('tok');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe('tok');
    expect(request.mock.calls[0][1]).toMatch(/mySignIns[\s\S]*signIns[\s\S]*addedAt[\s\S]*canDisconnect[\s\S]*disconnectBlockedReason[\s\S]*hasEmail[\s\S]*connectable/);
    expect(request.mock.calls[0][1]).toMatch(/serverInfo[\s\S]*signInPages[\s\S]*connectUrl[\s\S]*disconnectUrl/);
  });
  it('maps the answer: connect only where the server gave an address, disconnect whatever `connectable` says', async () => {
    request.mockResolvedValue(ANSWER);
    const v = await (await live()).read('tok');
    expect(v!.signIns).toEqual(ANSWER.mySignIns.signIns);
    expect(v!.hasEmail).toBe(true);
    expect(v!.connectable).toEqual(['APPLE', 'GITHUB']);
    expect(v!.pages).toEqual({
      connect: { APPLE: 'https://s.test/c/apple' },
      disconnect: { GOOGLE: 'https://s.test/d/google', APPLE: 'https://s.test/d/apple', GITHUB: 'https://s.test/d/github' },
    });
  });
  it('no pages published (not served) still gives the list, with no links', async () => {
    request.mockResolvedValue({ ...ANSWER, serverInfo: { signInPages: [] } });
    const v = await (await live()).read('tok');
    expect(v!.signIns).toHaveLength(1);
    expect(v!.pages).toEqual({ connect: {}, disconnect: {} });
  });
  it('a provider word the portal does not know is dropped from the rows and the pages', async () => {
    request.mockResolvedValue({ mySignIns: { ...ANSWER.mySignIns, connectable: ['APPLE', 'GITLAB'] }, serverInfo: { signInPages: [...ANSWER.serverInfo.signInPages, { provider: 'GITLAB', connectUrl: 'https://s.test/c/gitlab', disconnectUrl: 'https://s.test/d/gitlab' }] } });
    const v = await (await live()).read('tok');
    expect(v!.connectable).toEqual(['APPLE']);
    expect(Object.keys(v!.pages!.connect)).toEqual(['APPLE']);
  });
  it('no token, no read: nothing is asked and nothing is shown', async () => {
    expect(await (await live()).read(null)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
  it('a failed read rejects, so the loader logs it and shows no section', async () => {
    request.mockRejectedValue(new Error('boom'));
    await expect((await live()).read('tok')).rejects.toThrow('boom');
  });
  it('keeps a sign-in that cannot be disconnected with the server\'s reason, and drops one with an unknown provider', async () => {
    const stuck = { provider: 'APPLE', addedAt: null, canDisconnect: false, disconnectBlockedReason: 'Only way in.' };
    request.mockResolvedValue({ ...ANSWER, mySignIns: { ...ANSWER.mySignIns, signIns: [stuck, { provider: 'GITLAB', addedAt: null, canDisconnect: true, disconnectBlockedReason: null }] } });
    const v = await (await live()).read('tok');
    expect(v!.signIns).toEqual([stuck]);
  });
  it('a page with no disconnect address gives no disconnect link, and a connect-only page keeps its connect link', async () => {
    request.mockResolvedValue({ ...ANSWER, serverInfo: { signInPages: [{ provider: 'APPLE', connectUrl: 'https://s.test/c/apple', disconnectUrl: null }] } });
    const v = await (await live()).read('tok');
    expect(v!.pages).toEqual({ connect: { APPLE: 'https://s.test/c/apple' }, disconnect: {} });
  });
  it('an answer with no signInPages at all still gives the list', async () => {
    request.mockResolvedValue({ mySignIns: ANSWER.mySignIns, serverInfo: {} });
    expect((await (await live()).read('tok'))!.signIns).toHaveLength(1);
  });
});
