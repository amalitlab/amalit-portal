// portal#3340: sort on the server. A grid that sorts only the rows it holds shows the first page of the
// list in the wrong order: the true first rows are on a page it never fetched. The server now takes
// `sort: [{ field, direction }]` (hadron-server#603), sorts the WHOLE list and then pages it, so a grid
// passes the reader's sort through and stops sorting itself.
//
// A column maps to a server field by id. A column with no entry (computed or joined in the portal)
// stays sorted in the browser, within the page the server sent.

export interface ServerSort {
  /** The column id. */
  id: string;
  desc: boolean;
}

/** Column id -> the server's sort field (a member of the list's `…SortField` enum). */
export type SortColumns = Readonly<Record<string, string>>;

export interface SortKey {
  field: string;
  direction: 'asc' | 'desc';
}

/** The URL params a list keeps its sort in. A page that holds several lists names them (`worklogSort`). */
export interface SortParams {
  sort: string;
  dir: string;
}
export const SORT_PARAMS: SortParams = { sort: 'sort', dir: 'dir' };

/** The server sort a URL asks for, or null when it asks for none (or for a column the server cannot sort). */
export function parseServerSort(params: URLSearchParams, columns: SortColumns, names: SortParams = SORT_PARAMS): ServerSort | null {
  const id = params.get(names.sort);
  if (!id || !Object.hasOwn(columns, id)) return null;
  return { id, desc: params.get(names.dir) === 'desc' };
}

/** True when the column is sorted by the server. */
export function isServerColumn(id: string | undefined, columns: SortColumns): boolean {
  return !!id && Object.hasOwn(columns, id);
}

/**
 * The same location with the sort replaced. A different sort is a different list, so the position
 * (`page`, `offset`, `cursor`) is dropped: page 3 of one order is not page 3 of another.
 * `positionParams` names the params that hold the position on this list.
 */
export function withServerSort(href: string, sort: ServerSort | null, positionParams: readonly string[] = ['page'], names: SortParams = SORT_PARAMS): string {
  const url = new URL(href, 'http://sort.invalid');
  for (const name of positionParams) url.searchParams.delete(name);
  if (sort) {
    url.searchParams.set(names.sort, sort.id);
    url.searchParams.set(names.dir, sort.desc ? 'desc' : 'asc');
  } else {
    url.searchParams.delete(names.sort);
    url.searchParams.delete(names.dir);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The two parts of a `sort` input, for a call to write out literally. The input-key gate reads the keys of an input
 * written at the call (`{ sort: [{ field: …, direction: … }] }`) and cannot read one a helper builds, so the call
 * site spells the keys and takes only the values from here.
 */
export function sortField(sort: ServerSort, columns: SortColumns): string {
  if (!Object.hasOwn(columns, sort.id)) throw new Error(`"${sort.id}" is not a column the server sorts`);
  return columns[sort.id]!;
}
export function sortDirection(sort: ServerSort): 'asc' | 'desc' {
  return sort.desc ? 'desc' : 'asc';
}
