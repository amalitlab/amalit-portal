/**
 * portal#3794 (LOCAL F2, BLIND F1): take a query parameter out of the address once a page has used it, without a new load.
 *
 * A form action's 303 lands on a HARD load, and SvelteKit's `replaceState` throws until its router is up ("Cannot call replaceState(...)
 * before router is initialized"), from `onMount` and from `afterNavigate('enter')` alike (shown on a real load, not a stub). So the first try waits for the
 * load to settle, and a refusal is tried again every 50 ms, up to 20 times. A router that never takes it is said once on the console, never swallowed.
 */
import { replaceState } from '$app/navigation';

const EVERY_MS = 50;
const TRIES = 20;

/** Starts the removal and returns its cancel, for a page torn down before the load settles. */
export function dropQueryParamWhenReady(name: string): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let tries = 0;
  const attempt = () => {
    timer = null;
    const url = new URL(window.location.href);
    if (!url.searchParams.has(name)) return;
    url.searchParams.delete(name);
    tries += 1;
    try {
      replaceState(url, {});
    } catch (e) {
      if (tries >= TRIES) { console.warn(`[questions] could not remove ?${name} from the address:`, e); return; }
      timer = setTimeout(attempt, EVERY_MS);
    }
  };
  timer = setTimeout(attempt, 0);
  return () => { if (timer !== null) clearTimeout(timer); timer = null; };
}
