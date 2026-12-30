import { ClientError } from 'graphql-request';

import { ACCOUNT_SUSPENDED } from './suspension-code';
import { suspendedAccountStrings } from './i18n/suspended-account-strings';

export { ACCOUNT_SUSPENDED };

/**
 * True when the server refused a request of this credential with the code ACCOUNT_SUSPENDED.
 *
 * The code is the whole test. A 403 alone is also what a role check answers, and a 503, a network failure or an
 * internal error is an outage: none of those is a suspension, and trying again after one of them can help. The
 * words in a message are never read either: only `extensions.code` counts, and only on a GraphQL error the server
 * sent, so a page that shows this cannot be reached without the server having answered a credential.
 */
export function isAccountSuspended(err: unknown): boolean {
  if (!(err instanceof ClientError)) return false;
  const errors = err.response?.errors;
  if (!Array.isArray(errors)) return false;
  return errors.some((entry) => entry?.extensions?.code === ACCOUNT_SUSPENDED);
}

/** The error body every place that shows the suspended page raises or returns: the page heading and the code, and
 * nothing of the server's answer. One builder, so the server hook, the client hook, the loaders' body and the app
 * layout cannot drift apart. */
export function suspendedErrorBody(): { message: string; code: typeof ACCOUNT_SUSPENDED } {
  return { message: suspendedAccountStrings.heading(), code: ACCOUNT_SUSPENDED };
}
