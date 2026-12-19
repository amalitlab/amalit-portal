import { publicServerBaseUrl } from '$lib/public-server-base-url';

/**
 * portal#3312 — where a person with no passkey registers one: the server's own registration page, the same link the
 * account page shows. The portal links to it; it does not own it. Isomorphic, so a component can use it directly.
 */
export function passkeyRegisterUrl(): string {
  return `${publicServerBaseUrl().replace(/\/+$/, '')}/passkeys/register`;
}
