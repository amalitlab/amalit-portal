import { extractGqlErrorCode, extractGqlErrorExtensions } from '$lib/gql-error';
import { rateLimitedStrings } from '$lib/i18n/rate-limited-strings';

/**
 * portal#3743 (amalit-server#9616): the public forms (contact, invitation lookup) are refused with the typed
 * `RATE_LIMITED` and `extensions.retryAfterSeconds` once one address has used them too often. Returns the plain
 * refusal for that error, or null for any other, so a caller keeps its own message for everything else.
 *
 * The wait is the hint rounded UP to whole minutes, never under one: a missing, zero, negative or non-numeric hint
 * says one minute rather than nothing. Only the code and the hint are read; the server's own message never crosses.
 */
export function rateLimitedText(e: unknown): string | null {
  if (extractGqlErrorCode(e) !== 'RATE_LIMITED') return null;
  const hint = extractGqlErrorExtensions(e)?.retryAfterSeconds;
  const seconds = typeof hint === 'number' && Number.isFinite(hint) ? hint : 0;
  return rateLimitedStrings.wait(Math.max(1, Math.ceil(seconds / 60)));
}
