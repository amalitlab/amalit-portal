/** portal#1615 — a server's `{ items, total, hasMore }` answer over `all`, honouring limit and offset like the real page fields (default 20, cap 200). */
export function pageOf<T>(all: readonly T[], vars: { limit?: number | null; offset?: number | null } = {}) {
  const limit = Math.min(Math.max(vars.limit ?? 20, 0), 200);
  const offset = Math.max(vars.offset ?? 0, 0);
  return { items: all.slice(offset, offset + limit), total: all.length, hasMore: offset + limit < all.length, nextCursor: null as string | null };
}

/**
 * portal#3338 — a cursor-paged server answer (hrn:node:hadronmemory.com:specs:cor:api:120:05) over `all`: `{ items, total, hasMore,
 * nextCursor }`. The cursor is opaque and BOUND to one list (`list`: the App, the includeHidden value), as the server's is: a cursor
 * from another list, or one sent together with an offset, is refused with a thrown Error, so a reader that reuses a cursor across lists
 * or mixes offset in fails loudly instead of passing on a forgiving fixture. `nextCursor` is null exactly at the end.
 */
export function cursorPageOf<T>(all: readonly T[], list: string, vars: { limit?: number | null; offset?: number | null; after?: string | null } = {}) {
  const limit = Math.min(Math.max(vars.limit ?? 20, 0), 200);
  if (vars.after != null && vars.offset != null) throw new Error('after cannot be combined with offset');
  let start = Math.max(vars.offset ?? 0, 0);
  if (vars.after != null) {
    const m = /^cur\|(.*)\|(\d+)$/.exec(vars.after);
    if (!m || m[1] !== list) throw new Error('cursor belongs to another list');
    start = Number(m[2]);
  }
  const end = start + limit;
  return { items: all.slice(start, end), total: all.length, hasMore: end < all.length, nextCursor: end < all.length ? `cur|${list}|${end}` : null };
}
