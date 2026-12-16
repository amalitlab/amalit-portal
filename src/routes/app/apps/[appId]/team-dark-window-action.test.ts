/**
 * portal#3303 (hadron-server#4531, hrn:node:hadronmemory.com:specs:cor:agt:050:34): the dark-team window setting.
 * The action sends exactly the App and the whole number it was given, leaves the range to the server and shows
 * the server's sentence for a refusal; the read keeps ok / hidden / failed apart.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UPDATE_TEAM_DARK_WINDOW_MUTATION } from '$lib/server/queries';
import { loadTeamDarkWindow } from '$lib/server/team-dark-window';
import { READ_GROUP_KEYS, TAB_READS } from './first-screen';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ updateApp: { id: 'app-1' } });
});

async function run(seconds?: string) {
  const { actions } = await import('./+page.server');
  const fd = new FormData();
  if (seconds !== undefined) fd.set('seconds', seconds);
  return actions.setTeamDarkWindow({ request: { formData: async () => fd }, params: { appId: 'app-1' }, locals: { token: 'tok' } } as never);
}
const gqlError = (code: string, message: string) => ({ response: { errors: [{ message, extensions: { code } }] } });
type Fail = { status: number; data: { teamDarkWindowError: string; uncertain?: boolean } };

describe('setTeamDarkWindow action', () => {
  it('sends exactly the App and the whole number', async () => {
    const result = await run('3600');
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(mockRequest.mock.calls[0]).toEqual([UPDATE_TEAM_DARK_WINDOW_MUTATION, { ref: 'app-1', teamDarkWindowSeconds: 3600 }]);
    expect(result).toEqual({ teamDarkWindowSaved: 3600 });
  });

  it.each(['', '  ', 'abc', '1.5', '60s', '-1e3', undefined])('%j is not a whole number: refused before any request', async (bad) => {
    const r = (await run(bad)) as unknown as Fail;
    expect(r.status).toBe(400);
    expect(r.data.teamDarkWindowError).toMatch(/whole number/i);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('a number too large to send is called too large, not "not a whole number" (BLIND F4)', async () => {
    const r = (await run('3000000000')) as unknown as Fail;
    expect(r.status).toBe(400);
    expect(r.data.teamDarkWindowError).toMatch(/too large/i);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('a number outside the range is sent as typed: the server owns the range', async () => {
    mockRequest.mockRejectedValueOnce(gqlError('BAD_USER_INPUT', 'teamDarkWindowSeconds must be between 600 and 86400.'));
    const r = (await run('5')) as unknown as Fail;
    expect(mockRequest.mock.calls[0][1]).toEqual({ ref: 'app-1', teamDarkWindowSeconds: 5 });
    expect(r.status).toBe(400);
    expect(r.data.teamDarkWindowError).toBe('teamDarkWindowSeconds must be between 600 and 86400.');
  });

  it.each([
    ['APP_MANAGER_REQUIRED', 403, /manages this App/],
    ['FORBIDDEN', 403, /manages this App/],
    ['APP_NOT_FOUND', 404, /access/],
    ['APP_UNINSTALLED', 409, /uninstalled/],
  ])('%s gets its own fixed words', async (code, status, text) => {
    mockRequest.mockRejectedValueOnce(gqlError(code, 'server internals'));
    const r = (await run('900')) as unknown as Fail;
    expect(r.status).toBe(status);
    expect(r.data.teamDarkWindowError).toMatch(text);
    expect(r.data.teamDarkWindowError).not.toContain('server internals');
  });

  it('a transport failure may have committed: uncertain, never "Not saved"', async () => {
    mockRequest.mockRejectedValueOnce(new TypeError('fetch failed'));
    const r = (await run('900')) as unknown as Fail;
    expect(r.status).toBe(502);
    expect(r.data.uncertain).toBe(true);
    expect(r.data.teamDarkWindowError).not.toMatch(/not saved/i);
  });
});

describe('loadTeamDarkWindow', () => {
  const client = { request: mockRequest } as never;
  it('ok carries the stored window', async () => {
    mockRequest.mockResolvedValueOnce({ teamHealth: { appId: 'a', dark: false, episodeStart: null, windowSeconds: 7200, workers: [] } });
    expect(await loadTeamDarkWindow(client, 'app-1')).toEqual({ kind: 'ok', seconds: 7200 });
  });
  it('an answer without a window is failed, never the default', async () => {
    mockRequest.mockResolvedValueOnce({ teamHealth: { appId: 'a', dark: false, episodeStart: null, workers: [] } });
    expect(await loadTeamDarkWindow(client, 'app-1')).toEqual({ kind: 'failed' });
  });
  it('an answer with no teamHealth object is failed, never a crash', async () => {
    mockRequest.mockResolvedValueOnce({});
    expect(await loadTeamDarkWindow(client, 'app-1')).toEqual({ kind: 'failed' });
  });
  it('a refusal is hidden: the setting is absent, not a default', async () => {
    mockRequest.mockRejectedValueOnce(gqlError('APP_NOT_FOUND', 'x'));
    expect(await loadTeamDarkWindow(client, 'app-1')).toEqual({ kind: 'hidden' });
  });
  it('anything else is failed, never the default', async () => {
    mockRequest.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await loadTeamDarkWindow(client, 'app-1')).toEqual({ kind: 'failed' });
  });
});

describe('the Settings tab reads the window', () => {
  it('the settings tab owns the teamDarkWindow key', () => {
    expect(TAB_READS.settings).toContain('darkWindow');
    expect(READ_GROUP_KEYS.darkWindow).toEqual(['teamDarkWindow']);
  });
});
