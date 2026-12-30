// STUB (portal#3755, red first): the real module lands with the implementation commit.
export const SUSPENDED_HEADER = 'x-account-suspended';
export function installSuspendedFetchGuard(_win: Pick<Window, 'fetch'>): () => void {
  return () => {};
}
