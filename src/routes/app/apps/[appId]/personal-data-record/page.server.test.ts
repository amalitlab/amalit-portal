/**
 * portal#3335 — the record's loader and its paging endpoint. The server's gate is the authority: a refused read is
 * the same not-found page as a missing App, never an empty record.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PII_ACCESS_RECORDS_QUERY } from '$lib/server/pii-access';
import { load } from './+page.server';
import { GET } from './page/+server';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
const gqlError = (code: string) => ({ response: { errors: [{ message: 'x', extensions: { code } }] } });
const page = { hasMore: true, endCursor: 'c1', items: [] };
beforeEach(() => { request.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

const run = (fn: unknown, ev: Record<string, unknown>) => (fn as (e: unknown) => Promise<any>)({ params: { appId: 'app-1' }, locals: { token: 't' }, ...ev });
async function status(p: Promise<unknown>) { try { await p; return 200; } catch (e) { return (e as { status: number }).status; } }

describe('load', () => {
  it('reads the newest page first, with no cursor, and names the App and the people', async () => {
    request.mockImplementation(async (q: string) => {
      if (q === PII_ACCESS_RECORDS_QUERY) return { piiAccessRecords: page };
      if (q.includes('PiiRecordApp')) return { app: { id: 'app-1', name: 'Team', viewerManages: true } };
      return { appSecurityReviewers: [{ userId: 'u1', name: 'Ada' }] };
    });
    const d = await run(load, {});
    expect(request.mock.calls.find((c) => c[0] === PII_ACCESS_RECORDS_QUERY)![1]).toEqual({ appRef: 'app-1', limit: 50 });
    expect(d).toMatchObject({ appId: 'app-1', appName: 'Team', first: page, reviewerNames: { u1: 'Ada' } });
  });
  it('a refused read is the not-found page, and a failed read is 503, never an empty record', async () => {
    request.mockRejectedValue(gqlError('APP_NOT_FOUND'));
    expect(await status(run(load, {}))).toBe(404);
    request.mockReset();
    request.mockRejectedValue(gqlError('INTERNAL_SERVER_ERROR'));
    expect(await status(run(load, {}))).toBe(503);
  });
  it('a person who may read the record but not the reviewers sees ids, not an error', async () => {
    request.mockImplementation(async (q: string) => {
      if (q === PII_ACCESS_RECORDS_QUERY) return { piiAccessRecords: page };
      if (q.includes('PiiRecordApp')) return { app: { id: 'app-1', name: 'Team', viewerManages: false } };
      throw gqlError('APP_NOT_FOUND');
    });
    expect((await run(load, {})).reviewerNames).toEqual({});
  });
});

describe('the older-page endpoint', () => {
  const get = (q: string) => run(GET, { url: new URL(`http://x/page${q}`) });
  it('passes the cursor on and returns the page', async () => {
    request.mockResolvedValue({ piiAccessRecords: page });
    const res = await get('?after=c1');
    expect(request.mock.calls[0][1]).toEqual({ appRef: 'app-1', limit: 50, after: 'c1' });
    expect(await res.json()).toEqual(page);
  });
  it('no cursor is the newest page, which is what "Start again" reads', async () => {
    request.mockResolvedValue({ piiAccessRecords: page });
    await get('');
    expect(request.mock.calls[0][1]).toEqual({ appRef: 'app-1', limit: 50 });
  });
  it('reads the App the route names, never one a query value names', async () => {
    request.mockResolvedValue({ piiAccessRecords: page });
    await get('?after=c&appId=other&appRef=other');
    expect(request.mock.calls[0][1]).toMatchObject({ appRef: 'app-1' });
  });
  it('refuses an empty or oversize cursor without a read', async () => {
    expect(await status(get('?after='))).toBe(400);
    expect(await status(get(`?after=${'x'.repeat(600)}`))).toBe(400);
    expect(request).not.toHaveBeenCalled();
  });
  it('a refusal is 404 and a failure 503', async () => {
    request.mockRejectedValue(gqlError('APP_NOT_FOUND'));
    expect(await status(get('?after=c'))).toBe(404);
    request.mockReset();
    request.mockRejectedValue(gqlError('INTERNAL_SERVER_ERROR'));
    expect(await status(get('?after=c'))).toBe(503);
  });
});
