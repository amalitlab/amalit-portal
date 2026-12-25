// portal#3340: the table side of a server-sorted grid. A header click on a column the server can sort asks the server
// (navigates to the same list with `sort`/`dir`); the grid then shows the rows in the order it was sent
// (`manualSorting`). A click on a column only the portal can compute (joined or derived) sorts the page the grid
// holds, in the browser, as before: the server's order is then not the display order, so `manualSorting` is off.
import { goto } from '$app/navigation';
import type { SortingState, Updater } from '@tanstack/table-core';
import type { SavedView } from './savedView';
import { isServerColumn, type ServerSort, type SortColumns } from './server-sort';

export interface ServerSortOptions {
  columns: SortColumns;
  /** The sort the loader served (null when the reader chose none). Read live: it changes on every navigation. */
  served: () => ServerSort | null;
  /** The order the list has when the reader chose none; null when the server's own order is not one of the columns. */
  fallback: ServerSort | null;
  /** This location with that sort (null: none), and no position: page 3 of one order is not page 3 of another. */
  href?: (sort: ServerSort | null) => string;
  /** Navigation, replaceable in a test. */
  go?: (href: string) => unknown;
  /** For a list that is not a location (a dialog): asked instead of navigating, and it re-reads from the start. */
  apply?: (sort: ServerSort | null) => unknown;
  /** True when the reader is past the first page. Restoring a saved view automatically would drop that position. */
  atPosition?: () => boolean;
}

const asState = (sort: ServerSort | null): SortingState => (sort ? [{ id: sort.id, desc: sort.desc }] : []);
const same = (a: ServerSort | null, b: ServerSort | null) => (a === null && b === null) || (!!a && !!b && a.id === b.id && a.desc === b.desc);

export function createServerSort(options: ServerSortOptions) {
  const go = options.go ?? ((href: string) => goto(href, { keepFocus: true, noScroll: true }));
  // No column the server sorts: no server list stands behind the grid, so every sort is the browser's.
  const clientOnly = Object.keys(options.columns).length === 0;
  /** A sort on a column only the portal can compute: it orders the page the grid holds, never the list. */
  let local = $state.raw<SortingState | null>(null);
  const shown = $derived(options.served() ?? options.fallback);

  const sorting = $derived(local ?? asState(shown));

  /**
   * `explicit`: the reader chose this (a header click), so it stays in the link even when it is the default order:
   * a link without a sort reads as "chose nothing", and a saved view may then be restored over it. A saved view
   * being applied is not a choice: its default order is the clean link.
   */
  function choose(next: ServerSort | null, explicit = true) {
    if (clientOnly || (next && !isServerColumn(next.id, options.columns))) {
      local = asState(next);
      return;
    }
    local = null;
    if (same(next, shown) && (options.served() !== null || !explicit)) return;
    const asked = !explicit && same(next, options.fallback) ? null : next;
    if (options.apply) void options.apply(asked);
    else void go(options.href!(asked));
  }

  return {
    get sorting(): SortingState { return sorting; },
    /** True while the order on screen is the server's. */
    get manualSorting(): boolean { return !clientOnly && local === null; },
    /** Forget a browser-side sort (a dialog that reopens starts from the default order). */
    reset() { local = null; },
    onSortingChange(updater: Updater<SortingState>) {
      const next = (typeof updater === 'function' ? updater(sorting) : updater)[0];
      const now = sorting[0];
      // A browser-side sort on a computed column cycling to "none" hands the order back to the server's: it must not
      // navigate, which would drop the server sort and the page the reader is on.
      if (!next && local !== null && !clientOnly) {
        local = null;
        return;
      }
      // The grid cycles a text column ascending, descending, then none. On a column the server sorts, "none" would
      // land back on the default order the reader is already looking at, and the other direction could never be
      // reached from the header: turn it over instead.
      if (!next && now && local === null && isServerColumn(now.id, options.columns)) {
        choose({ id: now.id, desc: !now.desc });
        return;
      }
      choose(next ? { id: next.id, desc: next.desc } : null);
    },
    /** For `options.meta`: a saved view's sort is the sort on screen, and restoring one asks the server. */
    meta: {
      getServerView: () => ({ sorting: sorting, columnFilters: [] }),
      applyServerView: (view: SavedView, applied?: { initial?: boolean }) => {
        // Restoring the automatic default must not override a sort the link itself carries.
        if (applied?.initial && (options.served() || options.atPosition?.())) return;
        const first = view.sorting?.[0];
        // A view with no sort is the default order, not a request to leave the page for a link without one.
        choose(first ? { id: first.id, desc: first.desc } : options.fallback, false);
      },
    },
  };
}
