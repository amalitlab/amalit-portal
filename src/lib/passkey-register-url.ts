import { publicServerBaseUrl } from '$lib/public-server-base-url';

/**
 * portal#3312 — where a person with no passkey registers one: the server's own registration page, the same link the
 * account page shows. The portal links to it; it does not own it. Isomorphic, so a component can use it directly.
 *
 * portal#3662 (amalit-server#8429): the page takes where the person came from as `?return=`, a value from a FIXED list, never a
 * URL: `account` (Cancel goes back to /app/account) or `action` (opened in a new tab from an act that needed a passkey; the page
 * says to close the tab). Anything else is dropped and the page runs with no return target, so a caller-supplied string can
 * never become a redirect (hrn:node:hadronmemory.com:specs:cor:aut:040:02 keeps registration on the server-hosted page).
 */
export type PasskeyReturnTarget = 'account' | 'action';

const RETURN_TARGETS: readonly PasskeyReturnTarget[] = ['account', 'action'];

export function passkeyRegisterUrl(target: PasskeyReturnTarget): string {
  const base = `${publicServerBaseUrl().replace(/\/+$/, '')}/passkeys/register`;
  // The list is the only source of the query value: the input is compared to it, never concatenated.
  const listed = RETURN_TARGETS.find((t) => t === target);
  return listed ? `${base}?return=${listed}` : base;
}
