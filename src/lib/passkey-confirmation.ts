import { extractGqlErrorCode, extractGqlErrorExtensions } from '$lib/gql-error';
import { publicServerBaseUrl } from '$lib/public-server-base-url';

/**
 * portal#3312 — an act the server asks a passkey for (hadron-server#7225, #6560): minting an API key, deleting an
 * account, and giving someone an organization's OWNER role. Where the server asks, the call does not act. It stages a
 * request and answers a coded refusal; the person finishes the act on a page the server hosts.
 *
 * - `PASSKEY_CONFIRMATION_REQUIRED` with `extensions.requestId` and `extensions.ceremonyUrl` (`<server>/confirmations/<id>`):
 *   the act is pending. With no request id the server staged nothing and gave nothing to open (`no-request`): a plain
 *   refusal, never a ceremony.
 * - `PASSKEY_CONFIRMATION_UNAVAILABLE` (hadron-server#7419, portal#3503; rule hrn:node:hadronmemory.com:specs:cor:aut:040, QRC = A): this caller can never
 *   confirm: an impersonation, a run, a worker session or an App key. `extensions.reason` names one of them, chosen by an
 *   order the server set; nothing is staged and no link is given. The portal branches on the CODE, never on the reason:
 *   the reason only picks the words, and an unknown or missing one still gets the refusal with no ceremony.
 * - `PASSKEY_REGISTRATION_REQUIRED`: the person has no passkey; nothing was staged.
 * - `PASSKEY_COOLING_OFF` with `extensions.windowEndsAt`: every live passkey is still in its first-passkey window (the
 *   server's head 8e9bfc05); nothing was staged and nothing changed.
 * - `ACT_CONFIRMATION_LIMIT`: a sixth open request; nothing was staged.
 *
 * Client-safe: pages and actions share the one reading of the answer, so no surface decides it on its own.
 */
export type PasskeyConfirmation =
  /** A request is waiting. `ceremonyUrl` is null when the server's link failed the shape check; the request still waits. */
  | { kind: 'pending'; ceremonyUrl: string | null }
  /** This session can never confirm (`PASSKEY_CONFIRMATION_UNAVAILABLE`). `reason` is one the portal knows, else null. Never a link. */
  | { kind: 'unavailable'; reason: PasskeyUnavailableReason | null }
  /** The server asked for a passkey confirmation but gave no request to open: nothing was staged, nothing is offered. */
  | { kind: 'no-request' }
  | { kind: 'registration' }
  | { kind: 'cooling-off'; windowEndsAt: string | null }
  | { kind: 'limit' };

/** The reasons the server names for a caller that can never confirm (hadron-server#7419). The type is derived from this list, so the two cannot drift. */
export const PASSKEY_UNAVAILABLE_REASONS = ['IMPERSONATION', 'RUN', 'WORKER_SESSION', 'APP_KEY'] as const;
export type PasskeyUnavailableReason = (typeof PASSKEY_UNAVAILABLE_REASONS)[number];

/** The reason, only when it is exactly one the portal has words for; anything else is null (a generic refusal, not a failure). */
function unavailableReason(value: unknown): PasskeyUnavailableReason | null {
  return PASSKEY_UNAVAILABLE_REASONS.find((reason) => reason === value) ?? null;
}

/** The act a notice is about; it only picks the sentence. */
export type PasskeyAct = 'api-key' | 'delete-account' | 'delete-other-account' | 'owner-grant' | 'owner-invite';

/**
 * The server's ceremony link, only when it points at THIS deployment's server and has exactly the shape the server
 * states: `/confirmations/<this request's id>` on the server's own origin, with no credentials, query or fragment.
 * Anything else is not rendered as a link: the page still says the act is pending.
 */
function ceremonyLink(requestId: string, value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let url: URL;
  let server: URL;
  try {
    url = new URL(value);
    server = new URL(publicServerBaseUrl());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.origin !== server.origin) return null;
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') return null;
  if (url.pathname !== `/confirmations/${encodeURIComponent(requestId)}`) return null;
  return url.href;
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
  // The code decides. Nothing else in the answer (a request id, a link) can turn this into a ceremony.
  if (code === 'PASSKEY_CONFIRMATION_UNAVAILABLE') return { kind: 'unavailable', reason: unavailableReason(extractGqlErrorExtensions(e)?.reason) };
  if (code !== 'PASSKEY_CONFIRMATION_REQUIRED') return null;
  const ext = extractGqlErrorExtensions(e);
  const requestId = ext?.requestId;
  if (typeof requestId !== 'string' || requestId === '') return { kind: 'no-request' };
  return { kind: 'pending', ceremonyUrl: ceremonyLink(requestId, ext?.ceremonyUrl) };
}
