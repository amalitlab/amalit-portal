import { goto } from '$app/navigation';
import { SUSPENDED_HEADER } from '$lib/suspension-code';

export { SUSPENDED_HEADER };

/**
 * portal#3755: the one shared client helper. A fetch answered with the suspended marker takes the person to the
 * suspended page, once; the caller still gets its response and falls to its own failure text for that instant.
 * Installed once from the root layout. Returns the function that puts the original `fetch` back.
 */
export function installSuspendedFetchGuard(win: Pick<Window, 'fetch'>): () => void {
  const original = win.fetch;
  let navigated = false;
  win.fetch = async (...args: Parameters<typeof fetch>) => {
    const response = await original.apply(win, args);
    if (!navigated && response.status === 403 && response.headers.get(SUSPENDED_HEADER) === '1') {
      navigated = true;
      void goto('/app/suspended');
    }
    return response;
  };
  return () => {
    win.fetch = original;
  };
}
