/**
 * portal#3338: both API-key inventories (an App's `appKeysPage`, the caller's `myUserApiKeysPage`) follow the server's cursor
 * (hrn:node:hadronmemory.com:specs:cor:api:120:05): page one carries no offset, every later page carries the previous page's
 * `nextCursor` as `after` and no offset, a cursor is never reused across lists, and a failed page fails the whole read.
 * `cursorPageOf` binds its cursor to one list and refuses `after` together with `offset`, as the server does.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cursorPageOf } from '$lib/test/pagedFixture';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

import { loadAppKeys } from './app-keys';
import { readUserApiKeys } from './user-api-keys';
import { PAGE_SIZE } from './paged';

type Vars = { appRef?: string; includeHidden?: boolean; limit?: number; offset?: number; after?: string };
const row = (id: string) => ({ id, label: id, keyPreview: 'hdr_...abcd', createdAt: 'x', lastUsedAt: null, revokedAt: null });
const rows = (n: number, prefix = 'k') => Array.from({ length: n }, (_, i) => row(`${prefix}${i}`));
const gqlError = (code: string) => ({ response: { errors: [{ message: code, extensions: { code } }] } });
const appClient = { request } as never;

beforeEach(() => {
  request.mockReset();
});

describe('loadAppKeys reads through nextCursor (portal#3338)', () => {
  it.each([21, 45, 201])('%i keys: every key, page one without offset, later pages with `after` and without offset', async (n) => {
    request.mockImplementation(async (_q: string, v: Vars) => ({ appKeysPage: cursorPageOf(rows(n), `app:${v.appRef}`, v) }));
    await expect(loadAppKeys(appClient, 'app-1')).resolves.toEqual({ kind: 'ok', keys: rows(n) });
    expect(request).toHaveBeenCalledTimes(Math.ceil(n / PAGE_SIZE));
    const calls = request.mock.calls.map(([, v]) => v as Vars);
    expect(calls[0].after ?? null).toBeNull();
    for (const v of calls) {
      expect(v.offset).toBeUndefined();
      expect(v.limit).toBe(PAGE_SIZE);
    }
    for (const v of calls.slice(1)) expect(v.after).toEqual(expect.stringMatching(/^cur\|app:app-1\|/));
  });
  it('a refused page is the refusal state, never a shortened list', async () => {
    request.mockImplementation(async (_q: string, v: Vars) => {
      if (v.after) throw gqlError('FORBIDDEN');
      return { appKeysPage: cursorPageOf(rows(60), 'app:app-1', v) };
    });
    await expect(loadAppKeys(appClient, 'app-1')).resolves.toEqual({ kind: 'hidden' });
    request.mockImplementation(async (_q: string, v: Vars) => {
      if (v.after && v.after.endsWith('|40')) throw gqlError('INTERNAL_SERVER_ERROR');
      return { appKeysPage: cursorPageOf(rows(60), 'app:app-1', v) };
    });
    await expect(loadAppKeys(appClient, 'app-1')).resolves.toEqual({ kind: 'failed' });
  });
  it('two Apps read at once never share a cursor', async () => {
    request.mockImplementation(async (_q: string, v: Vars) => ({
      appKeysPage: cursorPageOf(v.appRef === 'a' ? rows(45, 'a') : rows(30, 'b'), `app:${v.appRef}`, v),
    }));
    const [a, b] = await Promise.all([loadAppKeys(appClient, 'a'), loadAppKeys(appClient, 'b')]);
    expect(a).toEqual({ kind: 'ok', keys: rows(45, 'a') });
    expect(b).toEqual({ kind: 'ok', keys: rows(30, 'b') });
    for (const [, v] of request.mock.calls as Array<[string, Vars]>) expect(v.offset).toBeUndefined();
  });
});

describe('readUserApiKeys reads through nextCursor (portal#3338)', () => {
  it.each([21, 45, 201])('%i keys: every key, no offset anywhere, includeHidden kept on every page', async (n) => {
    request.mockImplementation(async (_q: string, v: Vars) => ({ myUserApiKeysPage: cursorPageOf(rows(n), `me:${v.includeHidden}`, v) }));
    await expect(readUserApiKeys('tok', true)).resolves.toEqual(rows(n));
    expect(request).toHaveBeenCalledTimes(Math.ceil(n / PAGE_SIZE));
    for (const [, v] of request.mock.calls as Array<[string, Vars]>) {
      expect(v.offset).toBeUndefined();
      expect(v.limit).toBe(PAGE_SIZE);
      expect(v.includeHidden).toBe(true);
    }
  });
  it('the hidden and the visible read never share a cursor', async () => {
    request.mockImplementation(async (_q: string, v: Vars) => ({
      myUserApiKeysPage: cursorPageOf(v.includeHidden ? rows(50, 'h') : rows(25, 'v'), `me:${v.includeHidden}`, v),
    }));
    const [shown, all] = await Promise.all([readUserApiKeys('tok', false), readUserApiKeys('tok', true)]);
    expect(shown).toEqual(rows(25, 'v'));
    expect(all).toEqual(rows(50, 'h'));
    for (const [, v] of request.mock.calls as Array<[string, Vars]>) expect(v.offset).toBeUndefined();
  });
  it('a failed later page rejects the whole read', async () => {
    request.mockImplementation(async (_q: string, v: Vars) => {
      if (v.after) throw new Error('boom');
      return { myUserApiKeysPage: cursorPageOf(rows(60), 'me:false', v) };
    });
    await expect(readUserApiKeys('tok', false)).rejects.toThrow('boom');
  });
});
