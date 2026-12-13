/**
 * portal#3176 — a refused Approve whose page reload FAILS. Kit then loads a new document, or shows an error page;
 * neither keeps the page memory the refusal lives in (portal#3144), so one copy is left in this tab's storage for
 * whichever of the two comes next.
 *
 * It holds the fixed refusal copy and what is needed to match it, nothing that could approve: no revision, no form
 * (hrn:node:hadronmemory.com:specs:cor:dmo:120:02). Read once: the first taker removes it, shown or not, so another
 * node or viewer discards it. Every access is guarded: storage that is blocked or full must change nothing.
 *
 * Only kit's reload fallback, a plain navigation from that same page, carries it into a new document. Back, a user
 * reload, a typed address or a return from elsewhere is the reader coming back, not the reload failing.
 */
const KEY = 'portal:approve-refusal';
/** The new document follows the failed reload at once; after this a leftover copy says nothing. */
export const APPROVE_REFUSAL_WINDOW_MS = 2 * 60 * 1000;

export interface ApproveRefusal {
  viewer: string;
  node: string;
  /** The node page's path, for the error page, which has no node to go by. */
  path: string;
  text: string;
}

export function keepApproveRefusal({ viewer, node, path, text }: ApproveRefusal, now: number = Date.now()): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ viewer, node, path, text, at: now }));
  } catch {
    // the page still holds it in memory
  }
}

export function dropApproveRefusal(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing was kept
  }
}

/** After a client-side navigation committed: leaving for another page discards the copy. */
export function dropApproveRefusalOnLeave({ from, to }: { from: { url: URL } | null; to: { url: URL } | null }): void {
  if (from && to && to.url.pathname !== from.url.pathname) dropApproveRefusal();
}

function isReloadFallback(): boolean {
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  if (entry && entry.type !== 'navigate') return false;
  if (!document.referrer) return false;
  const from = new URL(document.referrer);
  return from.origin === location.origin && from.pathname === location.pathname;
}

/**
 * Once, as a new document starts and before anything in it reads the copy: keep it only when this document is kit's
 * reload fallback for the same path. Decided here so that the node page and the error page cannot differ.
 */
export function settleApproveRefusalForDocument(): void {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw === null) return;
    let keep = false;
    try {
      keep = (JSON.parse(raw) as Partial<ApproveRefusal> | null)?.path === location.pathname && isReloadFallback();
    } catch {
      // malformed: nothing to keep
    }
    if (!keep) sessionStorage.removeItem(KEY);
  } catch {
    // nothing was kept
  }
}

/** The kept text, if it is this viewer's and about this node (or this page). Removes whatever is stored. */
export function takeApproveRefusal(on: { viewer: string | null | undefined } & ({ node: string } | { path: string }), now: number = Date.now()): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw === null) return null;
    sessionStorage.removeItem(KEY);
    const kept = JSON.parse(raw) as Partial<ApproveRefusal & { at: number }> | null;
    if (!kept || typeof kept.text !== 'string' || kept.text === '' || typeof kept.at !== 'number') return null;
    const age = now - kept.at;
    if (age < 0 || age > APPROVE_REFUSAL_WINDOW_MS) return null;
    if (!on.viewer || kept.viewer !== on.viewer) return null;
    return ('node' in on ? kept.node === on.node : kept.path === on.path) ? kept.text : null;
  } catch {
    return null;
  }
}
