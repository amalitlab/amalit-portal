import { extractGqlErrorCode } from '$lib/gql-error';
import { safeRedirect } from '$lib/safeRedirect';

/**
 * portal#3645 — a destructive act the server will only take from a sign-in at most ten minutes old
 * (amalit-server#8539, hrn:node:hadronmemory.com:specs:cor:aut:040:09) answers `FRESH_SIGN_IN_REQUIRED`. The act did not happen. The portal sends the
 * person through a fresh sign-in and back to the step that asks for it, never into the act itself: they confirm again.
 *
 * Shared by every action that hits the window (account deletion today; admin deletion, portal#3646, next).
 */
export const FRESH_SIGN_IN_CODE = 'FRESH_SIGN_IN_REQUIRED';

/** The act that asked for the fresh sign-in; it picks the sentence on the sign-in page and nothing else. */
export type FreshSignInAct = 'delete-account' | 'delete-other-account';

/** The act named in a sign-in URL, only when it is one the portal knows; anything else is the self-deletion default. */
export function freshSignInActFrom(value: string | null): FreshSignInAct {
  return value === 'delete-other-account' ? 'delete-other-account' : 'delete-account';
}

/** `/signin?reason=` value that makes the sign-in page say why the person is being asked again. */
export const FRESH_SIGN_IN_REASON = 'fresh-sign-in';

export function isFreshSignInRequired(e: unknown): boolean {
  return extractGqlErrorCode(e) === FRESH_SIGN_IN_CODE;
}

/**
 * The sign-in URL for `returnTo`. `returnTo` goes through the open-redirect guard (#439): a value that is not a
 * same-origin local path becomes the dashboard, never an off-site target.
 */
export function freshSignInUrl(returnTo: string, act?: FreshSignInAct): string {
  const params = new URLSearchParams({ reason: FRESH_SIGN_IN_REASON, redirect: safeRedirect(returnTo) });
  // portal#3690: only the sentence on the sign-in page differs by act, never the rule. A fixed token, no person's data.
  if (act) params.set('act', act);
  return `/signin?${params}`;
}
