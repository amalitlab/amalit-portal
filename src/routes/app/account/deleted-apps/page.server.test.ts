/**
 * portal#3415 — /app/account/deleted-apps: the viewer's deleted Apps that still have a personal-data access record.
 * The server's gate decides who sees which; a failed read is never an empty list.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETED_APPS_WITH_RECORD_QUERY } from '$lib/server/pii-access';
import { load } from './+page.server';
import { GET } from './page/+server';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
const gqlError = (code: string) => ({ response: { errors: [{ message: 'x', extensions: { code } }] } });
const page = { hasMore: true, endCursor: 'c1', items: [{ appId: 'a1', name: 'Old', deletedAt: '2026-12-01T00:00:00Z' }] };
beforeEach(() => { request.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

const run = (fn: unknown, ev: Record<string, unknown>) => (fn as (e: unknown) => Promise<any>)({ locals: { token: 't', impersonation: null }, ...ev });
async function status(p: Promise<unknown>) { try { await p; return 200; } catch (e) { return (e as { status: number }).status; } }

describe('load', () => {
  it('reads the first page', async () => {
    request.mockResolvedValue({ deletedAppsWithPiiAccessRecord: page });
    const d = await run(load, {});
    expect(request.mock.calls[0][0]).toBe(DELETED_APPS_WITH_RECORD_QUERY);
    expect(d).toEqual({ unavailable: false, first: page });
  });
  it('does not ask while signed in as someone else: the server would answer not-found, which is not "none"', async () => {
    const d = await run(load, { locals: { token: 't', impersonation: { id: 'u9' } } });
    expect(request).not.toHaveBeenCalled();
    expect(d).toEqual({ unavailable: true, first: null });
  });
  it('a failed or refused read is a 503, never an empty list', async () => {
    request.mockRejectedValue(gqlError('INTERNAL_SERVER_ERROR'));
    expect(await status(run(load, {}))).toBe(503);
    request.mockReset();
    request.mockRejectedValue(gqlError('APP_NOT_FOUND'));
    expect(await status(run(load, {}))).toBe(503);
  });
});

describe('the next-page endpoint', () => {
  const get = (q: string) => run(GET, { url: new URL(`http://x/page${q}`) });
  it('passes the cursor on and returns the page', async () => {
    request.mockResolvedValue({ deletedAppsWithPiiAccessRecord: page });
    expect(await (await get('?after=c1')).json()).toEqual(page);
    expect(request.mock.calls[0][1]).toEqual({ after: 'c1', limit: 20 });
  });
  it('is not asked for an impersonated session: 403 and no read', async () => {
    expect(await status(run(GET, { url: new URL('http://x/page?after=c1'), locals: { token: 't', impersonation: { id: 'u9' } } }))).toBe(403);
    expect(request).not.toHaveBeenCalled();
  });
  it('needs a cursor, and one that is ours', async () => {
    expect(await status(get(''))).toBe(400);
    expect(await status(get('?after='))).toBe(400);
    expect(await status(get(`?after=${'x'.repeat(513)}`))).toBe(400);
    expect(request).not.toHaveBeenCalled();
  });
  it('a failed read is a 503', async () => {
    request.mockRejectedValue(gqlError('INTERNAL_SERVER_ERROR'));
    expect(await status(get('?after=c1'))).toBe(503);
  });
});
