/**
 * portal#3338, portal#3377: the cursor reader (hrn:node:hadronmemory.com:specs:cor:api:120:05). Each answer the contract forbids
 * throws; a failed page fails the whole read; the page bound is exact.
 */
import { describe, expect, it, vi } from 'vitest';
import { MAX_PAGES, PAGE_SIZE, PagingError, readAllCursorPages } from './paged';

const rows = (n: number, prefix = 'k') => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}` }));
const page = (items: Array<{ id: string }>, nextCursor: string | null) => ({ items, total: 99, hasMore: nextCursor !== null, nextCursor });

describe('readAllCursorPages', () => {
  it('hands the previous nextCursor to the next read and stops when it is null', async () => {
    const read = vi.fn(async (_limit: number, after: string | null) => (after === null ? page(rows(2), 'c1') : after === 'c1' ? page(rows(2, 'm'), 'c2') : page(rows(1, 'z'), null)));
    const got = await readAllCursorPages(read);
    expect(got.map((r) => r.id)).toEqual(['k0', 'k1', 'm0', 'm1', 'z0']);
    expect(read.mock.calls).toEqual([[PAGE_SIZE, null], [PAGE_SIZE, 'c1'], [PAGE_SIZE, 'c2']]);
  });
  it('a page that throws rejects the whole read, never the pages so far', async () => {
    const read = async (_l: number, after: string | null) => { if (after) throw new Error('boom'); return page(rows(2), 'c1'); };
    await expect(readAllCursorPages(read)).rejects.toThrow('boom');
  });
  it('a cursor the server repeats throws instead of looping', async () => {
    const read = vi.fn(async (_l: number, after: string | null) => page(rows(1, after ?? 'f'), 'same'));
    await expect(readAllCursorPages(read)).rejects.toBeInstanceOf(PagingError);
    expect(read).toHaveBeenCalledTimes(2); // refused at once, not left to the page bound
  });
  it('hasMore without a cursor throws at once', async () => {
    const cut = vi.fn(async () => ({ items: rows(1), total: 5, hasMore: true, nextCursor: null }));
    await expect(readAllCursorPages(cut)).rejects.toBeInstanceOf(PagingError);
    expect(cut).toHaveBeenCalledTimes(1);
  });
  it('a cursor on the last page throws', async () => {
    await expect(readAllCursorPages(async () => ({ items: rows(1), total: 1, hasMore: false, nextCursor: 'x' }))).rejects.toBeInstanceOf(PagingError);
  });
  it('a page without the nextCursor field throws, on a one-page list too', async () => {
    const forgot = async () => ({ items: rows(1), total: 1, hasMore: false }) as never;
    await expect(readAllCursorPages(forgot)).rejects.toBeInstanceOf(PagingError);
    // portal#3406: the message pins the explicit check; without it the last-page-cursor branch throws the same class.
    await expect(readAllCursorPages(forgot)).rejects.toThrow('no nextCursor field');
  });
  it('a row id that comes back twice throws, on one page and across pages', async () => {
    const within = async () => page([{ id: 'a' }, { id: 'a' }], null);
    await expect(readAllCursorPages(within)).rejects.toBeInstanceOf(PagingError);
    await expect(readAllCursorPages(within)).rejects.toThrow('twice');
    const across = async (_l: number, after: string | null) => (after === null ? page([{ id: 'a' }], 'c1') : page([{ id: 'a' }], null));
    await expect(readAllCursorPages(across)).rejects.toBeInstanceOf(PagingError);
    await expect(readAllCursorPages(across)).rejects.toThrow('twice');
  });
  it('bounds a server that never ends at exactly MAX_PAGES reads', async () => {
    let n = 0;
    const read = vi.fn(async () => page(rows(1, `x${n}-`), `c${n++}`));
    await expect(readAllCursorPages(read)).rejects.toBeInstanceOf(PagingError);
    expect(read).toHaveBeenCalledTimes(MAX_PAGES);
  });
});
