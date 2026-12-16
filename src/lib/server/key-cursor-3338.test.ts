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
import { PAGE_SIZE, PagingError, readAllCursorPages } from './paged';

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

describe('readAllCursorPages (portal#3338)', () => {
  const page = (items: Array<{ id: string }>, nextCursor: string | null) => ({ items, total: 99, hasMore: nextCursor !== null, nextCursor });
  it('hands the previous nextCursor to the next read and stops when it is null', async () => {
    const read = vi.fn(async (_limit: number, after: string | null) => (after === null ? page(rows(2), 'c1') : after === 'c1' ? page(rows(2, 'm'), 'c2') : page(rows(1, 'z'), null)));
    const got = await readAllCursorPages(read);
    expect(got.map((r) => r.id)).toEqual(['k0', 'k1', 'm0', 'm1', 'z0']);
    expect(read.mock.calls).toEqual([[PAGE_SIZE, null], [PAGE_SIZE, 'c1'], [PAGE_SIZE, 'c2']]);
  });
  it('a page that throws rejects the read', async () => {
    const read = async (_l: number, after: string | null) => { if (after) throw new Error('boom'); return page(rows(2), 'c1'); };
    await expect(readAllCursorPages(read)).rejects.toThrow('boom');
  });
  it('a cursor the server repeats throws instead of looping', async () => {
    const read = vi.fn(async (_l: number, after: string | null) => page(rows(1, after ?? 'f'), 'same'));
    await expect(readAllCursorPages(read)).rejects.toBeInstanceOf(PagingError);
    expect(read).toHaveBeenCalledTimes(2); // refused at once, not left to the page bound
  });
  it('hasMore without a cursor, and a cursor without hasMore, both throw', async () => {
    const cut = vi.fn(async () => ({ items: rows(1), total: 5, hasMore: true, nextCursor: null }));
    await expect(readAllCursorPages(cut)).rejects.toBeInstanceOf(PagingError);
    expect(cut).toHaveBeenCalledTimes(1); // a list that would be cut short is refused at once
    await expect(readAllCursorPages(async () => ({ items: rows(1), total: 1, hasMore: false, nextCursor: 'x' }))).rejects.toBeInstanceOf(PagingError);
  });
  it('bounds a server that never ends', async () => {
    let n = 0;
    await expect(readAllCursorPages(async () => page(rows(1, `x${n}`), `c${n++}`))).rejects.toBeInstanceOf(PagingError);
  });
});
