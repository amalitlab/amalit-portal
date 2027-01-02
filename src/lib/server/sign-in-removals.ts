/**
 * amalit-portal#3833 (amalit-server#9907): the server side of the notice of a pending sign-in removal.
 *
 * `readSignInRemovals` is what the /app layout asks. It answers the OPEN requests, or a failed read: a failure, or an
 * unknown-field error from a server that predates the feature, must show nothing and never break a signed-in page. A suspended
 * account's refusal is the one thing it re-throws, so the layout answers it as it answers every other refused read (#3746).
 * `stopRemoval` is the stop: its answer is a closed set the page words itself.
 */
import { gqlClient } from '$lib/server/api';
import { extractGqlErrorCode } from '$lib/gql-error';
import { isAccountSuspended } from '$lib/suspension';
import { MY_SIGN_IN_REMOVALS_QUERY, STOP_SIGN_IN_REMOVAL_MUTATION } from '$lib/server/queries';
import { openRemovals, type SignInRemovalsView, type StopOutcome } from '$lib/sign-in-removals/model';

export async function readSignInRemovals(token: string | null | undefined): Promise<Exclude<SignInRemovalsView, null>> {
  try {
    const r = await gqlClient(token).request<{ mySignInRemovals: unknown }>(MY_SIGN_IN_REMOVALS_QUERY);
    return { kind: 'ok', open: openRemovals(r?.mySignInRemovals) };
  } catch (e) {
    if (isAccountSuspended(e)) throw e;
    // Reported, not swallowed (hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch). The page shows nothing (the layout) or a plain "could not load" (settings).
    console.error('[sign-in-removals] the read failed — no notice this load:', e);
    return { kind: 'failed' };
  }
}

/** The one stop. `SIGN_IN_REMOVAL_NOT_FOUND` is a request that names nothing or that the caller may not stop. */
export async function stopRemoval(token: string | null | undefined, id: string): Promise<StopOutcome> {
  try {
    const r = await gqlClient(token).request<{ stopSignInRemoval: { provider?: unknown; state?: unknown } | null }>(STOP_SIGN_IN_REMOVAL_MUTATION, { requestId: id });
    const stopped = r?.stopSignInRemoval;
    if (stopped && stopped.state === 'STOPPED' && typeof stopped.provider === 'string') return { id, kind: 'stopped', provider: stopped.provider };
    // An answer that is not STOPPED (applied or dropped in the meantime) is not a stop: say so plainly and reload the list.
    return { id, kind: 'not-found' };
  } catch (e) {
    const code = extractGqlErrorCode(e);
    if (code === 'SIGN_IN_REMOVAL_NOT_FOUND') return { id, kind: 'not-found' };
    if (code === 'FORBIDDEN') return { id, kind: 'refused' };
    console.error('[sign-in-removals] the stop failed:', e);
    return { id, kind: 'failed' };
  }
}
