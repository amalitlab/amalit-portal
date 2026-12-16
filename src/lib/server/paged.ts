/**
 * portal#1615 — follow a paged list to its end (hrn:node:hadronmemory.com:specs:cor:api:120:04, :05).
 *
 * The API-key lists decide things (a truncated key inventory hides a live key from revocation), so a consumer must follow the
 * pages to the end rather than show page one as the whole list. The page size is PAGE_SIZE (20, the spec's default for a client
 * whose user asked for no more) and is never raised to save round trips. Every list is read through the server's cursor
 * (readAllCursorPages, portal#3338, portal#3376).
 */
export const PAGE_SIZE = 20;
export const MAX_PAGES = 500;

export class PagingError extends Error {}

/** The server always answers a selected `nextCursor` with a string or null; `undefined` means the query forgot to select it. */
export type CursorPageEnvelope<T> = { items: T[]; total: number; hasMore: boolean; nextCursor: string | null };

/**
 * portal#3338 — follow a cursor-paged list to its end (hrn:node:hadronmemory.com:specs:cor:api:120:05).
 *
 * The server's `nextCursor` continues one list from exactly where the previous page stopped, so a key revoked, hidden or created
 * between two pages cannot shift a row past the read: none of the restarts, total checks and page-one re-read that offsets needed.
 * Page one is asked with no cursor and no offset; every later page with the previous page's `nextCursor` and no offset. The cursor
 * lives in this call's own state, so it cannot reach another list, App or `includeHidden` value.
 *
 * A page that throws propagates, the caller shows its usual error state, never the pages read so far as the list. An answer the
 * contract forbids throws instead of guessing: `hasMore` without a cursor (the list would be cut short), a cursor on the last page,
 * a cursor already used in this read (a loop), a row id that comes back twice, or a page without the `nextCursor` field at all.
 * MAX_PAGES bounds a server that never ends. The page size stays PAGE_SIZE.
 */
export async function readAllCursorPages<T extends { id: string }>(
  readPage: (limit: number, after: string | null) => Promise<CursorPageEnvelope<T>>,
): Promise<T[]> {
  const out: T[] = [];
  const used = new Set<string>();
  const seen = new Set<string>();
  let after: string | null = null;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    const page: CursorPageEnvelope<T> = await readPage(PAGE_SIZE, after);
    for (const item of page.items) {
      // hrn:node:hadronmemory.com:specs:cor:api:120:05: a cursor read repeats no row, so a repeated id means the server broke the rule; keeping it once would hide that.
      if (seen.has(item.id)) throw new PagingError('a row came back twice');
      seen.add(item.id);
      out.push(item);
    }
    if (page.nextCursor === undefined) throw new PagingError('the page has no nextCursor field (the query did not select it)');
    if (!page.hasMore) {
      if (page.nextCursor !== null) throw new PagingError('the last page carried a cursor');
      return out;
    }
    if (typeof page.nextCursor !== 'string' || page.nextCursor === '') throw new PagingError('the page has more but no cursor');
    if (used.has(page.nextCursor)) throw new PagingError('the cursor was already used');
    used.add(page.nextCursor);
    after = page.nextCursor;
  }
  throw new PagingError('too many pages');
}
