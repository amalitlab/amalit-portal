/** portal#3735 — stub; the reader lands with the implementation commit. */
export const OFFSET_PAGE_SIZE = 200;
export const OFFSET_MAX_PAGES = 500;
export class OffsetPagingError extends Error {}
export type OffsetPage<T> = { items: T[]; total: number; hasMore: boolean };
export async function readAllOffsetPages<T>(
  _readPage: (limit: number, offset: number) => Promise<OffsetPage<T> | null>,
  _opts: { key?: (row: T) => string } = {},
): Promise<{ items: T[]; total: number } | null> {
  throw new Error('not implemented');
}
