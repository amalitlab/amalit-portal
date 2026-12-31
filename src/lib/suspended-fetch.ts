import { goto } from '$app/navigation';
import { SUSPENDED_HEADER } from '$lib/suspension-code';

export { SUSPENDED_HEADER };

/**
 * portal#3755: the one shared client helper. A fetch answered with the suspended marker takes the person to the
 * suspended page, one navigation at a time; the caller still gets its response and falls to its own failure text for that instant.
 * Installed once from the root layout. Returns the function that puts the original `fetch` back.
 */
export function installSuspendedFetchGuard(win: Pick<Window, 'fetch'>): () => void {
  const original = win.fetch;
  let pending = false;
  win.fetch = async (...args: Parameters<typeof fetch>) => {
    const response = await original.apply(win, args);
    if (!pending && response.status === 403 && response.headers.get(SUSPENDED_HEADER) === '1' && globalThis.location?.pathname !== '/app/suspended') {
      // One navigation at a time; a later refusal, once the person has left the suspended page, takes them back.
      pending = true;
      // A navigation that rejects must not surface as an unhandled rejection; the .finally still runs after the .catch (#3759).
      void goto('/app/suspended')
        .catch(() => {})
        .finally(() => {
          pending = false;
        });
    }
    return response;
  };
  return () => {
    win.fetch = original;
  };
}
