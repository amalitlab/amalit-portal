/**
 * `findNodes` serves at most 200 rows however many are asked
 * (hrn:node:hadronmemory.com:specs:cor:api:090:04). Where the server says
 * whether more match (`FindNodesResult.hasMore`, hadron-server#7148/#7166) that
 * answer is used (`moreRowsPastPage`); a read that cannot say (`null`: vector,
 * hybrid, any `minScore`) is followed by a one-row read just past the page
 * (#3098), the probe kept for exactly that case (portal#3455).
 */
export const FIND_NODES_PAGE_MAX = 200;

/** What the one-row read answered. A read that cannot report on itself sends `hits` alone. */
export type PastPageRead = { hits: unknown[]; reason?: string | null; degraded?: string | null };

/**
 * An empty answer proves nothing when the search stopped before it finished, or
 * did not run at all. Other codes (an encrypted memory left out) say nothing
 * about how many rows match, and the first read carries them too.
 */
function lookedPastPage({ reason, degraded }: PastPageRead): boolean {
  if (reason === 'no_vector_index' || reason === 'embedding_unavailable') return false;
  return ![reason, ...(degraded ?? '').split(',')].some((code) => code?.trim() === 'stopped_early');
}

/**
 * Whether rows may match beyond the full-size page that returned `served`:
 * `true` is "more, or unknown", never a promise that more exist.
 * `readPastPage` must repeat that read with `limit: 1`, starting just past the page.
 *
 * A short page is read as the end because the resolver (`findNodes` in
 * hadron-server's `resolvers.query.node.ts`) pages in the database on the list,
 * keyword and regex paths, where only a row changing between the ranking and the
 * hydrate drops one. A vector page left short is re-ranked, and says
 * `stopped_early` if it is still incomplete, which the search surface reports.
 *
 * A probe that fails, or answers empty without having looked, leaves the answer
 * unknown. That is reported as `true`, so a list that may be cut is never shown
 * as whole, and the rows already read are kept: the second read can be refused
 * alone (regex search is rate limited).
 */
export async function mayHaveRowsPastPage(
  served: number,
  readPastPage: () => Promise<PastPageRead>,
  pageSize: number = FIND_NODES_PAGE_MAX,
): Promise<boolean> {
  if (served < pageSize) return false;
  try {
    const past = await readPastPage();
    return past.hits.length > 0 || !lookedPastPage(past);
  } catch (e) {
    console.error('[findNodes] read past the page failed:', e);
    return true;
  }
}

/**
 * Whether more rows follow the page, from the read's own `hasMore` where the
 * server answers it (true or false: no second read). `null`, or a server too old
 * to send it, is "does not say" and never "no more rows"
 * (hrn:node:hadronmemory.com:specs:cor:api:090:04): the probe decides, as above.
 * `pageSize` is the limit the page was asked with.
 */
export async function moreRowsPastPage(
  hasMore: boolean | null | undefined,
  served: number,
  pageSize: number,
  readPastPage: () => Promise<PastPageRead>,
): Promise<boolean> {
  if (typeof hasMore === 'boolean') return hasMore;
  return mayHaveRowsPastPage(served, readPastPage, pageSize);
}
