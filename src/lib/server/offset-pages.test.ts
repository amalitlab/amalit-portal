/**
 * portal#3735: the reader for the server's offset page siblings (`<field>Page(limit, offset)`, hrn:node:hadronmemory.com:specs:cor:api:120:04).
 * A list over the page cap (200) and a tree over 1000 are read to the end; a failed page fails the read; a contract-breaking answer throws.
 */
import { describe, expect, it, vi } from 'vitest';
import { OFFSET_MAX_PAGES, OFFSET_PAGE_SIZE, OffsetPagingError, readAllOffsetPages } from './offset-pages';

const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `r${from + i}`, v: 'first' }));
/** A server holding `n` rows: serves the page the way the field does (default cap 200, count-only at 0). */
const serve = (n: number) =>
  vi.fn(async (limit: number, offset: number) => {
    const take = Math.min(limit, Math.max(0, n - offset));
    return { items: rows(take, offset), total: n, hasMore: offset + take < n };
  });

describe('readAllOffsetPages', () => {
  it('asks for the page cap, not the default 20', async () => {
    expect(OFFSET_PAGE_SIZE).toBe(200);
    const read = serve(5);
    await readAllOffsetPages(read);
    expect(read.mock.calls).toEqual([[200, 0]]);
  });

  it.each([[0], [1], [20], [21], [200], [201], [450], [1001], [2500]])('reads a list of %i rows to the end, with its real total', async (n) => {
    const got = await readAllOffsetPages(serve(n));
    expect(got?.items).toHaveLength(n);
    expect(got?.total).toBe(n);
    expect(got?.items.map((r) => r.id)).toEqual(rows(n).map((r) => r.id));
  });

  it('continues from the rows already read', async () => {
    const read = serve(450);
    await readAllOffsetPages(read);
    expect(read.mock.calls).toEqual([[200, 0], [200, 200], [200, 400]]);
  });

  // The next offset is the rows READ, not the page size: a short page that still says hasMore must not skip rows.
  it('advances the offset by the rows a short page returned', async () => {
    const read = vi.fn(async (_l: number, offset: number) =>
      offset === 0 ? { items: rows(150), total: 170, hasMore: true } : { items: rows(20, 150), total: 170, hasMore: false });
    const got = await readAllOffsetPages(read);
    expect(read.mock.calls).toEqual([[200, 0], [200, 150]]);
    expect(got?.items.map((r) => r.id)).toEqual(rows(170).map((r) => r.id));
    expect(got?.total).toBe(170);
  });

  it('returns the total of the last page it read', async () => {
    const read = async (_l: number, offset: number) =>
      offset === 0 ? { items: rows(200), total: 201, hasMore: true } : { items: rows(2, 200), total: 202, hasMore: false };
    expect((await readAllOffsetPages(read))?.total).toBe(202);
  });

  it('a null first page is a missing list, not an empty one', async () => {
    expect(await readAllOffsetPages(async () => null)).toBeNull();
  });

  it('a null later page throws', async () => {
    const read = async (_l: number, offset: number) => (offset === 0 ? { items: rows(200), total: 300, hasMore: true } : null);
    await expect(readAllOffsetPages(read)).rejects.toBeInstanceOf(OffsetPagingError);
  });

  it('a page that throws fails the whole read, never the pages so far', async () => {
    const read = async (_l: number, offset: number) => {
      if (offset > 0) throw new Error('boom');
      return { items: rows(200), total: 300, hasMore: true };
    };
    await expect(readAllOffsetPages(read)).rejects.toThrow('boom');
  });

  it('hasMore on an empty page throws at once instead of looping', async () => {
    const read = vi.fn(async () => ({ items: [], total: 5, hasMore: true }));
    await expect(readAllOffsetPages(read)).rejects.toBeInstanceOf(OffsetPagingError);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a server that never ends stops at the page bound', async () => {
    const read = vi.fn(async (_l: number, offset: number) => ({ items: rows(1, offset), total: 99999, hasMore: true }));
    await expect(readAllOffsetPages(read)).rejects.toBeInstanceOf(OffsetPagingError);
    expect(read).toHaveBeenCalledTimes(OFFSET_MAX_PAGES);
  });

  it('a malformed page throws', async () => {
    await expect(readAllOffsetPages(async () => ({ items: 'x', total: 1, hasMore: false }) as never)).rejects.toBeInstanceOf(OffsetPagingError);
    await expect(readAllOffsetPages(async () => ({ items: [], total: 'x', hasMore: false }) as never)).rejects.toBeInstanceOf(OffsetPagingError);
  });

  it('a row that comes back on a second page is kept once when a key is given', async () => {
    // A row created between two reads shifts the next page by one: the last row of page one comes again.
    const read = async (_l: number, offset: number) =>
      offset === 0 ? { items: rows(200), total: 201, hasMore: true } : { items: rows(2, 199).map((r) => ({ ...r, v: 'second' })), total: 201, hasMore: false };
    const got = await readAllOffsetPages(read, { key: (r) => r.id });
    expect(got?.items).toHaveLength(201);
    // the first copy wins: the repeated row's later content is dropped
    expect(got?.items.find((r) => r.id === 'r199')?.v).toBe('first');
    expect(got?.items.find((r) => r.id === 'r200')?.v).toBe('second');
    expect(new Set(got?.items.map((r) => r.id)).size).toBe(201);
  });

  it('warns when the rows read differ from the total, and still returns them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const read = async (_l: number, offset: number) =>
      offset === 0 ? { items: rows(200), total: 201, hasMore: true } : { items: rows(2, 199), total: 201, hasMore: false };
    const got = await readAllOffsetPages(read, { key: (r) => r.id });
    expect(got?.items).toHaveLength(201);
    expect(warn).not.toHaveBeenCalled();
    const short = await readAllOffsetPages(async () => ({ items: rows(3), total: 5, hasMore: false }));
    expect(short).toMatchObject({ total: 5 });
    expect(short?.items).toHaveLength(3);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
