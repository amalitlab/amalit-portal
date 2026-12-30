/**
 * portal#3735 — follow one of the server's offset page siblings (`<field>Page(limit, offset)`, hrn:node:hadronmemory.com:specs:cor:api:120:04)
 * to its end.
 *
 * The old top-level lists cut a long answer silently or refused it. The page siblings never do: `{ items, total, hasMore }`, a default of 20,
 * a cap of 200 and `limit: 0` for the count alone. The portal's lists are small enough to show whole, so a reader asks for the cap, follows
 * `hasMore`, and hands back every row with the real `total`. A list over 200 and a tree over 1000 therefore render fully.
 *
 * A page that throws fails the whole read, never the pages read so far as the list. An answer the contract forbids throws instead of guessing:
 * `hasMore` on an empty page (the offset would never advance), a malformed page, a null page after the first. `OFFSET_MAX_PAGES` bounds a
 * server that never ends. Where the rows have an id, `key` keeps a row once: a row created between two reads shifts the next page by one, and
 * would otherwise come twice.
 */
export const OFFSET_PAGE_SIZE = 200;
export const OFFSET_MAX_PAGES = 500;

export class OffsetPagingError extends Error {}

export type OffsetPage<T> = { items: T[]; total: number; hasMore: boolean };

/**
 * Every row of a paged list, with its real total. The returned `total` is the LAST page's, read as the loop ends, and `items.length` can differ
 * from it: `key` drops a row that came back twice, and a write between two reads moves the count. When they differ a warning is logged; the loop
 * still ends on `hasMore` and is bounded by `OFFSET_MAX_PAGES`, never on the count. `null` when the FIRST page is null: a page field that answers null for a missing or
 * unreadable root (`agentTaskTreePage`) says "no such list", which is not an empty one.
 */
export async function readAllOffsetPages<T>(
  readPage: (limit: number, offset: number) => Promise<OffsetPage<T> | null>,
  opts: { key?: (row: T) => string } = {},
): Promise<{ items: T[]; total: number } | null> {
  const items: T[] = [];
  const seen = new Set<string>();
  let total = 0;
  let offset = 0;
  for (let pages = 0; pages < OFFSET_MAX_PAGES; pages += 1) {
    const page = await readPage(OFFSET_PAGE_SIZE, offset);
    if (page === null) {
      if (pages === 0) return null;
      throw new OffsetPagingError('a later page was null');
    }
    if (!page || !Array.isArray(page.items) || typeof page.total !== 'number' || !Number.isFinite(page.total)) {
      throw new OffsetPagingError('the page is malformed');
    }
    for (const row of page.items) {
      if (opts.key) {
        const k = opts.key(row);
        if (seen.has(k)) continue;
        seen.add(k);
      }
      items.push(row);
    }
    total = page.total;
    if (!page.hasMore) {
      if (items.length !== total) console.warn(`[offset-pages] read ${items.length} rows but the server counts ${total}`);
      return { items, total };
    }
    if (page.items.length === 0) throw new OffsetPagingError('the page has more but holds no rows');
    offset += page.items.length;
  }
  throw new OffsetPagingError('too many pages');
}
