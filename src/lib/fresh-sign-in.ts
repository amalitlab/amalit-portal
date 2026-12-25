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

/** `/signin?reason=` value that makes the sign-in page say why the person is being asked again. */
export const FRESH_SIGN_IN_REASON = 'fresh-sign-in';

export function isFreshSignInRequired(e: unknown): boolean {
  return extractGqlErrorCode(e) === FRESH_SIGN_IN_CODE;
}

/**
 * The sign-in URL for `returnTo`. `returnTo` goes through the open-redirect guard (#439): a value that is not a
 * same-origin local path becomes the dashboard, never an off-site target.
 */
export function freshSignInUrl(returnTo: string): string {
  const params = new URLSearchParams({ reason: FRESH_SIGN_IN_REASON, redirect: safeRedirect(returnTo) });
  return `/signin?${params}`;
}
