import { extractGqlErrorCode, extractGqlErrorExtensions } from '$lib/gql-error';

/**
 * portal#3312 — an act the server asks a passkey for (hadron-server#7225, #6560): minting an API key, deleting an
 * account, and giving someone an organization's OWNER role. Where the server asks, the call does not act. It stages a
 * request and answers a coded refusal; the person finishes the act on a page the server hosts.
 *
 * - `PASSKEY_CONFIRMATION_REQUIRED` with `extensions.requestId` and `extensions.ceremonyUrl` (`<server>/confirmations/<id>`):
 *   the act is pending. A worker session, App key, run or impersonation gets the same code with neither.
 * - `PASSKEY_REGISTRATION_REQUIRED`: the person has no passkey; nothing was staged.
 * - `PASSKEY_COOLING_OFF` with `extensions.windowEndsAt`: every live passkey is still in its first-passkey window (the
 *   server's head 8e9bfc05); nothing was staged and nothing changed.
 * - `ACT_CONFIRMATION_LIMIT`: a sixth open request; nothing was staged.
 *
 * Client-safe: pages and actions share the one reading of the answer, so no surface decides it on its own.
 */
export type PasskeyConfirmation =
  | { kind: 'pending'; ceremonyUrl: string | null }
  | { kind: 'registration' }
  | { kind: 'cooling-off'; windowEndsAt: string | null }
  | { kind: 'limit' };

/** The act a notice is about; it only picks the sentence. */
export type PasskeyAct = 'api-key' | 'delete-account' | 'owner-grant' | 'owner-invite';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The server's ceremony link, only when it has exactly the shape the server states: `/confirmations/<this request's id>`
 * on an https origin (http only for a local dev server), with no credentials, query or fragment. Anything else is not
 * rendered as a link: the page still says the act is pending.
 */
function ceremonyLink(requestId: unknown, value: unknown): string | null {
  if (typeof requestId !== 'string' || requestId === '' || typeof value !== 'string') return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
  if (!secure || url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') return null;
  if (url.pathname !== `/confirmations/${requestId}`) return null;
  return value;
}

/** The end of the window, only as the server's full ISO instant; anything else is not shown. */
function windowEnd(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** The passkey answer in a failed write, or null when it is anything else. */
export function passkeyConfirmation(e: unknown): PasskeyConfirmation | null {
  const code = extractGqlErrorCode(e);
  if (code === 'PASSKEY_REGISTRATION_REQUIRED') return { kind: 'registration' };
  if (code === 'ACT_CONFIRMATION_LIMIT') return { kind: 'limit' };
  if (code === 'PASSKEY_COOLING_OFF') return { kind: 'cooling-off', windowEndsAt: windowEnd(extractGqlErrorExtensions(e)?.windowEndsAt) };
  if (code !== 'PASSKEY_CONFIRMATION_REQUIRED') return null;
  const ext = extractGqlErrorExtensions(e);
  return { kind: 'pending', ceremonyUrl: ceremonyLink(ext?.requestId, ext?.ceremonyUrl) };
}
