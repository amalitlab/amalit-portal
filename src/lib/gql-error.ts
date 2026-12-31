import { ClientError } from 'graphql-request';
import { redirect } from '@sveltejs/kit';
import { t } from '$lib/i18n/t';
import { isAccountSuspended, suspendedErrorBody } from '$lib/suspension';

import { validRequestId } from '$lib/error-request-id';
// Existing platform/framework wire codes (hrn:node:hadronmemory.com:specs:cor:api:260:01 and the portal's
// pre-existing access/validation guards), not a catalog of domain refusals.
const frameworkAndAccessCodes: readonly string[] = ['BAD_USER_INPUT', 'FORBIDDEN', 'UNAUTHENTICATED', 'NOT_FOUND', 'GRAPHQL_VALIDATION_FAILED', 'GRAPHQL_PARSE_FAILED'];

type WireError = { message?: unknown; extensions?: Record<string, unknown> };
function firstError(e: unknown): WireError | undefined {
  if (!e || typeof e !== 'object' || !('response' in e)) return;
  const response = (e as { response?: { errors?: unknown } }).response;
  if (!Array.isArray(response?.errors)) return;
  const first = response.errors[0];
  return first && typeof first === 'object' ? first : undefined;
}

/** Structural ClientError test. graphql-request's ClientError (pinned 7.4.0,
 * runRequest.js) always sets exactly two own fields, `response` and `request`,
 * across every shape it wraps:
 * - a GraphQL reply with errors (response carries `errors`, maybe a `code`),
 * - a non-2xx with an unparseable body — a proxy 502/503 or a text 401 —
 *   where response is just `{ status, headers, body }` with NO `errors` key,
 * - a non-2xx whose body parsed as GraphQL (errors + status together).
 * The `request` side is `{ query, variables }`. Both fields are set together
 * and survive or drop together, so `response` alone (even with a numeric
 * `status`) is NOT enough: axios/ky/got-style errors carry the same shape.
 * Deliberately NOT instanceof: graphql-request can be
 * duplicated in the dependency graph and a re-thrown error keeps its shape,
 * not its class identity, so an instanceof test would silently go false while
 * the structural classification above kept working. */
export function hasClientErrorResponse(e: unknown): boolean {
  return !!e && typeof e === 'object' && 'response' in e && 'request' in e;
}

/** Classification is structural; a request id never proves a domain refusal.
 * Callers own their existing typed-code maps. Unknown GraphQL codes carry no
 * free text; only existing framework/access codes or a caller's explicit known refusal set may preserve text. */
export type GqlFailure =
  | { kind: 'internal'; code: 'INTERNAL_SERVER_ERROR'; requestId?: string }
  | { kind: 'graphql'; code: string | null }
  | { kind: 'transport' };
export function classifyGqlError(e: unknown): GqlFailure {
  const first = firstError(e);
  if (!first || (!first.extensions?.code && !first.message)) return { kind: 'transport' };
  const code = typeof first.extensions?.code === 'string' ? first.extensions.code : null;
  return code === 'INTERNAL_SERVER_ERROR'
    ? { kind: 'internal', code, requestId: validRequestId(first.extensions?.requestId) }
    : { kind: 'graphql', code };
}
const refusalCodes: readonly string[] = ['FORBIDDEN', 'UNAUTHENTICATED', 'BAD_USER_INPUT', 'NOT_FOUND'];
/**
 * Whether a failed write is a REFUSAL that provably came before any commit: a framework/access
 * code or one of the action's own known refusal codes (portal#2196: no `*_NOT_FOUND` suffix, so an
 * unrelated not-found is not proof that nothing was written). Anything else (an
 * INTERNAL_SERVER_ERROR, an unrecognised code, no response at all) can come after the server
 * committed, so the outcome is unknown and the page must lock and check (same rule as the worker
 * page's changeAgentRefusal).
 */
export function isDefiniteRefusal(e: unknown, known: readonly string[] = []): boolean {
  const failure = classifyGqlError(e);
  if (failure.kind !== 'graphql' || !failure.code) return false;
  return refusalCodes.includes(failure.code) || known.includes(failure.code);
}
export const internalErrorText = () => t('error.internal', 'Something went wrong on our side.');
/** portal#3753: where a form action or a server load sends a suspended person. The app layout answers for the credential
 * there (the same 403 with the code as on any /app page), and a reload after the lift goes on to the dashboard. */
export const SUSPENDED_LANDING = '/app/suspended';

export function extractGqlError(e: unknown, fallback: string, knownRefusals: readonly string[] = [], options: { transport?: 'fallback' } = {}): string {
  // portal#3753: every action and server load reads a failed request through this helper, so one check here covers
  // them: a suspended person is sent to the suspended page, not shown the action's generic failure. Only on the
  // server: a component reads this helper while rendering and must not navigate. Custom client `onError` handlers
  // swallow error results (`hrn:node:hadronmemory.com:hadron-portal:findings:custom-superform-onerror-swallows-error-results`),
  // so the answer is a redirect, which Kit and superforms both follow, not an error result.
  if (typeof window === 'undefined' && isAccountSuspended(e)) redirect(303, SUSPENDED_LANDING);
  const failure = classifyGqlError(e);
  if (failure.kind === 'internal') {
    return failure.requestId
      ? `${internalErrorText()} ${t('error.request-id', 'Request ID: {id}', { id: failure.requestId })}`
      : internalErrorText();
  }
  if (failure.kind === 'graphql') {
    // This is not a new server code vocabulary. Only the surface that already
    // handles a typed refusal opts in to its intentional server message.
    const first = firstError(e);
    return failure.code && (frameworkAndAccessCodes.includes(failure.code) || knownRefusals.includes(failure.code)) && typeof first?.message === 'string'
      ? first.message : internalErrorText();
  }
  // ClientError.message embeds the query/variables even for a non-GraphQL 503.
  // Genuine transport Error handling remains separate, per the stamped gate.
  return options.transport !== 'fallback' && e instanceof Error && !(e instanceof ClientError) ? e.message : fallback;
}

/** Legacy message-dependent CONTROL only, never reader copy. Generic and
 * unknown coded GraphQL faults cannot turn into a not-found/collision branch.
 * A known refusal may inspect its intentional text; old uncoded transport
 * fixtures retain their routing behavior without changing reader extraction. */
export function gqlErrorTextForBranching(e: unknown, knownRefusals: readonly string[] = []): string {
  const failure = classifyGqlError(e);
  if (failure.kind === 'internal') return '';
  if (failure.kind === 'graphql') {
    if (!failure.code || !knownRefusals.includes(failure.code)) return '';
    const message = firstError(e)?.message;
    return typeof message === 'string' ? message : '';
  }
  return e instanceof Error && !(e instanceof ClientError) ? e.message : '';
}

/** hadron-portal#2660: `createMemory` refuses a taken slug with the coded `CONFLICT` and the text
 * `A memory with URN "…" already exists`. `CONFLICT` is not specific to the slug, so the text is
 * still checked; any other code, or an uncoded failure, is not a taken memory URN. Returns the
 * server's own sentence (the same intentional text `extractGqlError` shows for a known refusal)
 * or null. */
export function takenMemoryUrnText(e: unknown): string | null {
  if (extractGqlErrorCode(e) !== 'CONFLICT') return null;
  const text = gqlErrorTextForBranching(e, ['CONFLICT']);
  return /memory with URN/i.test(text) ? text : null;
}

/** Explicit loader error body: do not put ids in titles, URLs or logs. */
export function gqlErrorBody(e: unknown, fallback: string): App.Error {
  // portal#3753: a loader that turns its failure into an error body shows the suspended page for this one.
  if (isAccountSuspended(e)) return suspendedErrorBody();
  const failure = classifyGqlError(e);
  if (failure.kind === 'internal') return { message: internalErrorText(), requestId: failure.requestId };
  return { message: failure.kind === 'graphql' ? internalErrorText() : fallback };
}

// Codes and extensions remain available for each surface's existing typed maps.
export function extractGqlErrorCode(e: unknown): string | null {
  const code = firstError(e)?.extensions?.code;
  return typeof code === 'string' ? code : null;
}
/**
 * portal#3795: whether `code` is the WHOLE answer: exactly one error, and no partial data. For a destructive call that may be sent
 * again on one specific refusal, an answer that also carries another error, or some data, is not that refusal, so it is not re-sent
 * (amalit-cli#4749's `OnlyErrorCodesAtRoot` is the same rule). Null data fields count as no data.
 */
export function isOnlyGqlErrorCode(e: unknown, code: string): boolean {
  const response = (e as { response?: { errors?: unknown; data?: unknown } } | null | undefined)?.response;
  const errors = response?.errors;
  if (!Array.isArray(errors) || errors.length !== 1) return false;
  const only = errors[0] as { extensions?: { code?: unknown } } | null;
  if (!only || only.extensions?.code !== code) return false;
  const data = response?.data;
  if (data != null && typeof data === 'object' && Object.values(data).some((v) => v != null)) return false;
  return data == null || typeof data === 'object';
}
export function extractGqlErrorExtensions(e: unknown): Record<string, unknown> | null {
  const ext = firstError(e)?.extensions;
  return ext && typeof ext === 'object' && !Array.isArray(ext) ? ext : null;
}
