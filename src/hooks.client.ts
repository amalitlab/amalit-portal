import type { HandleClientError } from '@sveltejs/kit';
import { isAccountSuspended } from '$lib/suspension';
import { ACCOUNT_SUSPENDED } from '$lib/suspension-code';
import { suspendedAccountStrings } from '$lib/i18n/suspended-account-strings';

/**
 * portal#3753: an error thrown in the browser (a universal load, a component) that carries ACCOUNT_SUSPENDED shows
 * the suspended page, as the server's `handleError` does for a server load. Nothing of the server's answer is
 * carried; every other error keeps the default message and gets no code.
 */
export const handleError: HandleClientError = ({ error, message }) => {
  if (isAccountSuspended(error)) return { message: suspendedAccountStrings.heading(), code: ACCOUNT_SUSPENDED };
  return { message };
};
