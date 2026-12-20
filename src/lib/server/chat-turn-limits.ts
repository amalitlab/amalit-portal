import { fail, redirect, type ActionFailure } from '@sveltejs/kit';
import type { GraphQLClient } from 'graphql-request';
import { t } from '$lib/i18n/t';
import { AGENT_CHAT_TURN_LIMITS_READ_QUERY, APP_CHAT_TURN_LIMITS_READ_QUERY, CHAT_TURN_LIMIT_MAXIMUMS_QUERY } from '$lib/server/queries';
import { signinRedirectFor } from '$lib/server/session-action-guard';
import { classifyGqlError, extractGqlError, extractGqlErrorCode, extractGqlErrorExtensions, isDefiniteRefusal } from '$lib/gql-error';
import { chatTurnLimitFieldOf, mergeChatTurnLimitsForm, parseChatTurnLimitsForm } from '$lib/chat-turn-limits';

type Subject = 'agent' | 'app';

/** portal#3037: the platform maximums, read at run time and never copied into the portal. A server that does not expose them shows none (null), never a guessed number. */
export async function loadChatTurnLimitMaximums(client: Pick<GraphQLClient, 'request'>): Promise<unknown> {
  try {
    const r = await client.request<{ chatTurnLimitMaximums?: unknown }>(CHAT_TURN_LIMIT_MAXIMUMS_QUERY);
    return r?.chatTurnLimitMaximums ?? null;
  } catch (e: unknown) {
    // Not shown, never guessed; the cause is logged so a server that stopped exposing them is not silent.
    // `network`: the request never got an answer; otherwise the server's own code, so a refused read and an outage read differently.
    console.warn('[chat-turn-limits] platform maximums unavailable:', extractGqlErrorCode(e) ?? (classifyGqlError(e).kind === 'transport' ? 'network' : 'error'));
    return null;
  }
}

/** Typed by its data: a bare `ReturnType<typeof fail>` is `ActionFailure<undefined>`, which would widen the page's ActionData. */
type Refusal = ActionFailure<{ chatTurnLimitsError: string }>;

/**
 * The page's answer to a refusal that provably came before any commit, or null when `e` is not one. Shared by the read before a save and
 * the save itself, so both refuse the same way. An expired sign-in is followed to sign-in (portal#3511), not shown as a failed save.
 */
function definiteRefusal(e: unknown, subject: Subject, url: URL): Refusal | null {
  const notFound = subject === 'agent' ? 'AGENT_NOT_FOUND' : 'APP_NOT_FOUND';
  if (!isDefiniteRefusal(e, [notFound])) return null;
  const code = extractGqlErrorCode(e);
  if (code === 'UNAUTHENTICATED') redirect(303, signinRedirectFor(url));
  if (code === 'FORBIDDEN') return forbidden(subject);
  if (code === notFound) return missing(subject);
  return null;
}
const forbidden = (subject: Subject) => fail(403, { chatTurnLimitsError: subject === 'agent'
  ? t('chat-turn-limits.error.forbidden-agent', 'Only whoever manages this agent can change this.')
  : t('chat-turn-limits.error.forbidden-app', 'Only whoever manages this App can change this.') });
const missing = (subject: Subject) => fail(404, { chatTurnLimitsError: subject === 'agent'
  ? t('chat-turn-limits.error.not-found-agent', 'This agent is not available to you.')
  : t('chat-turn-limits.error.not-found-app', 'This App is not available to you.') });

/**
 * The stored object, read just before a save (portal#3511). Never guessed: a read that failed or came back unusable is an answer
 * ("nothing was saved"), because merging over a guess could delete limits another client set. An App the viewer does not manage is refused
 * here, since its `chatTurnLimits` is null for a withheld view as well as for "none set".
 */
// portal#3511 item 11, checked on hadron-server main 4e92b13b: `Agent.chatTurnLimits` is a plain column that no resolver withholds (only `App.chatTurnLimits`
// is, in MEMBER_WITHHELD_APP_COLUMNS), so an Agent read that answers null is "none set" and needs no guard; the App read below is guarded by `viewerManages`.
async function readStored(client: Pick<GraphQLClient, 'request'>, subject: Subject, ref: string, url: URL): Promise<{ stored: unknown } | Refusal> {
  const unreadable = () => fail(502, { chatTurnLimitsError: t('chat-turn-limits.error.unreadable', 'Couldn’t read the current limits, so nothing was saved. Try again.') });
  try {
    if (subject === 'agent') {
      const r = await client.request<{ agent: { chatTurnLimits?: unknown } | null }>(AGENT_CHAT_TURN_LIMITS_READ_QUERY, { ref });
      if (!r?.agent) return missing(subject);
      const stored = r.agent.chatTurnLimits ?? null;
      return stored === null || (typeof stored === 'object' && !Array.isArray(stored)) ? { stored } : unreadable();
    }
    const r = await client.request<{ app: { chatTurnLimits?: unknown; viewerManages?: boolean | null } | null }>(APP_CHAT_TURN_LIMITS_READ_QUERY, { ref });
    if (!r?.app) return missing(subject);
    if (r.app.viewerManages !== true) return forbidden(subject);
    const stored = r.app.chatTurnLimits ?? null;
    return stored === null || (typeof stored === 'object' && !Array.isArray(stored)) ? { stored } : unreadable();
  } catch (e: unknown) {
    return definiteRefusal(e, subject, url) ?? unreadable();
  }
}

/**
 * portal#3037 (hadron-server#6103), portal#3511: save an Agent's or an App's lower chat turn limits. The server replaces the whole object, so
 * the stored one is read first and the person's edits are merged over it: keys they did not edit, known or not, go back unchanged. Only
 * `chatTurnLimits` is sent; null (nothing left at all) clears it. A value of the wrong shape is refused before any request, against its field;
 * the server's gate decides who may write, and its BAD_USER_INPUT names the field (`extensions.field`), shown against that field.
 */
export async function saveChatTurnLimits(opts: {
  client: Pick<GraphQLClient, 'request'>;
  mutation: string;
  ref: string;
  subject: Subject;
  formData: () => Promise<FormData>;
  /** The page's URL, so an expired sign-in comes back to it (the action selector is dropped). Required: there is no bare sign-in fallback. */
  url: URL;
}) {
  const { client, mutation, ref, subject, url } = opts;
  let fd: FormData;
  try {
    fd = await opts.formData();
  } catch {
    // A body that cannot be parsed is a 400 here, not a route error.
    return fail(400, { chatTurnLimitsError: t('chat-turn-limits.error.failed', 'Not saved. Try again.') });
  }
  const checked = parseChatTurnLimitsForm(fd);
  if (!checked.ok) return fail(400, { chatTurnLimitsFields: checked.errors });
  const read = await readStored(client, subject, ref, url);
  if (!('stored' in read)) return read;
  const merged = mergeChatTurnLimitsForm(fd, read.stored);
  if (!merged.ok) return fail(400, { chatTurnLimitsFields: merged.errors });
  try {
    await client.request(mutation, { ref, chatTurnLimits: merged.value });
    return { chatTurnLimitsSaved: true as const };
  } catch (e: unknown) {
    // Only a recognised refusal came before any commit; anything else may have come after one (never "Not saved").
    const refusal = definiteRefusal(e, subject, url);
    if (refusal) return refusal;
    if (!isDefiniteRefusal(e, [subject === 'agent' ? 'AGENT_NOT_FOUND' : 'APP_NOT_FOUND'])) return fail(502, { chatTurnLimitsError: t('chat-turn-limits.unconfirmed', 'Couldn’t confirm the save; checking…'), uncertain: true });
    if (extractGqlErrorCode(e) === 'BAD_USER_INPUT') {
      const field = chatTurnLimitFieldOf(extractGqlErrorExtensions(e));
      if (field) return fail(400, { chatTurnLimitsFields: { [field]: t('chat-turn-limits.error.refused', 'Enter a whole number from 1 up to the platform maximum, or leave it empty.') } });
      // A key the portal does not offer (it was kept as stored) that the server will not accept: say which, so it is not a mystery.
      const named = extractGqlErrorExtensions(e)?.field;
      if (typeof named === 'string' && named !== 'chatTurnLimits') {
        return fail(400, { chatTurnLimitsError: t('chat-turn-limits.error.unsupported-key', 'Not saved: this setting also holds “{key}”, which the server no longer accepts and this page cannot change.', { key: named }) });
      }
      return fail(400, { chatTurnLimitsError: extractGqlError(e, t('chat-turn-limits.error.failed', 'Not saved. Try again.'), ['BAD_USER_INPUT']) });
    }
    return fail(400, { chatTurnLimitsError: t('chat-turn-limits.error.failed', 'Not saved. Try again.') });
  }
}
