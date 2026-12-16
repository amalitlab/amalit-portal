/**
 * portal#1615 — follow a paged list to its end (hrn:node:hadronmemory.com:specs:cor:api:120:04).
 *
 * The four API-key lists decide things (a truncated key inventory hides a live
 * key from revocation), so a consumer must follow the pages to the end rather
 * than show page one as the whole list. The page size is PAGE_SIZE (20, the
 * spec's default for a client whose user asked for no more) and is never raised
 * to save round trips.
 *
 * A page read that throws propagates: the caller shows its usual error state,
 * never the pages read so far as if they were the list. An answer that cannot
 * make progress (hasMore with no items, or no new item) throws rather than
 * loops, and MAX_PAGES bounds a server that keeps saying hasMore.
 *
 * Offset paging over a list that changes is not stable: a key revoked or hidden
 * on a page already read shifts every later row up by one, and the next page
 * silently skips a live key (hrn:node:hadronmemory.com:specs:cor:api:120:04
 * gives no cursor). So a read counts as complete only when every page reported
 * the same `total` AND the rows collected equal that total; otherwise it starts
 * over, at most MAX_RESTARTS times, and then fails like any refused read. A
 * created key shifts rows the other way (a duplicate, kept once by id) and is
 * caught by the same count. A revoke plus a create leaves the total alone, so a
 * multi-page read also re-reads page one at the end and starts over if it moved.
 * Not detectable with offsets: one key leaving the middle while another joins
 * the middle between two page reads (a hidden key un-hidden, say) with the
 * total and page one unchanged. The read then returns a key that was revoked
 * after its page was read AND misses the key that joined later in the list: not
 * a coherent snapshot, and a live key can be absent. Closing that needs a
 * cursor or a version token from the server (a follow-up), not more client
 * checks; until then a refresh shows the right list.
 */
export const PAGE_SIZE = 20;
export const MAX_PAGES = 500;
export const MAX_RESTARTS = 3;

export type PageEnvelope<T> = { items: T[]; total: number; hasMore: boolean };

export class PagingError extends Error {}

/** One pass; `null` when the list moved under it (total changed, or the rows collected are not the total). */
async function readOnce<T extends { id: string }>(
  readPage: (limit: number, offset: number) => Promise<PageEnvelope<T>>,
): Promise<T[] | null> {
  const out: T[] = [];
  const seen = new Set<string>();
  let total: number | null = null;
  let first: string | null = null;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    const page = await readPage(PAGE_SIZE, out.length);
    if (total !== null && page.total !== total) return null;
    total = page.total;
    first ??= page.items.map((i) => i.id).join('\0');
    let added = 0;
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
      added += 1;
    }
    if (!page.hasMore) {
      if (out.length !== total) return null;
      // A revoke plus a create leaves the total alone but moves the first page
      // (newest first). A single-page read is one atomic answer; skip the check.
      if (pages === 0) return out;
      const again = await readPage(PAGE_SIZE, 0);
      // The re-read carries its own total: a key joining at the tail leaves page one alone.
      return again.total === total && again.items.map((i) => i.id).join('\0') === first ? out : null;
    }
    if (added === 0) throw new PagingError('page made no progress');
  }
  throw new PagingError('too many pages');
}

export async function readAllPages<T extends { id: string }>(
  readPage: (limit: number, offset: number) => Promise<PageEnvelope<T>>,
): Promise<T[]> {
  for (let attempt = 0; attempt <= MAX_RESTARTS; attempt += 1) {
    const got = await readOnce(readPage);
    if (got) return got;
  }
  throw new PagingError('list kept changing while it was read');
}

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
 * or a cursor already used in this read (a loop). MAX_PAGES bounds a server that never ends. The page size stays PAGE_SIZE.
 */
export type CursorPageEnvelope<T> = { items: T[]; total: number; hasMore: boolean; nextCursor: string | null };

export async function readAllCursorPages<T>(
  readPage: (limit: number, after: string | null) => Promise<CursorPageEnvelope<T>>,
): Promise<T[]> {
  const out: T[] = [];
  const used = new Set<string>();
  let after: string | null = null;
  for (let pages = 0; pages < MAX_PAGES; pages += 1) {
    const page: CursorPageEnvelope<T> = await readPage(PAGE_SIZE, after);
    out.push(...page.items);
    if (!page.hasMore) {
      if (page.nextCursor !== null && page.nextCursor !== undefined) throw new PagingError('the last page carried a cursor');
      return out;
    }
    if (typeof page.nextCursor !== 'string' || page.nextCursor === '') throw new PagingError('the page has more but no cursor');
    if (used.has(page.nextCursor)) throw new PagingError('the cursor was already used');
    used.add(page.nextCursor);
    after = page.nextCursor;
  }
  throw new PagingError('too many pages');
}
