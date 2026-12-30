import { ClientError } from 'graphql-request';
import type { HandleClientError } from '@sveltejs/kit';
import { isAccountSuspended, suspendedErrorBody } from '$lib/suspension';

/**
 * portal#3753: an error thrown in the browser (a universal load, a component) that carries ACCOUNT_SUSPENDED shows
 * the suspended page, as the server's `handleError` does for a server load. Nothing of the server's answer is
 * carried; every other error keeps the default message and gets no code.
 *
 * Defining this hook replaces Kit's default client logger, so it logs itself: the failure's name and message for an
 * Error with its message and stack, and nothing of a ClientError (see below).
 */
export const handleError: HandleClientError = ({ error, message, status }) => {
  if (isAccountSuspended(error)) {
    console.error('[portal] request refused: account suspended', { status });
    return suspendedErrorBody();
  }
  // As the server hook: a ClientError's message and stack embed the query and variables, so log neither.
  const details = error instanceof ClientError ? { type: 'ClientError' } : error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : { type: typeof error };
  console.error('[portal] unexpected client error', { status, error: details });
  return { message };
};
