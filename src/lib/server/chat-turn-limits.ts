import { fail } from '@sveltejs/kit';
import type { GraphQLClient } from 'graphql-request';
import { t } from '$lib/i18n/t';
import { CHAT_TURN_LIMIT_MAXIMUMS_QUERY } from '$lib/server/queries';
import { extractGqlError, extractGqlErrorCode, extractGqlErrorExtensions, isDefiniteRefusal } from '$lib/gql-error';
import { chatTurnLimitFieldOf, parseChatTurnLimitsForm } from '$lib/chat-turn-limits';

type Subject = 'agent' | 'app';

/** portal#3037: the platform maximums, read at run time and never copied into the portal. A server that does not expose them shows none (null), never a guessed number. */
export async function loadChatTurnLimitMaximums(client: Pick<GraphQLClient, 'request'>): Promise<unknown> {
  try {
    const r = await client.request<{ chatTurnLimitMaximums?: unknown }>(CHAT_TURN_LIMIT_MAXIMUMS_QUERY);
    return r?.chatTurnLimitMaximums ?? null;
  } catch (e: unknown) {
    // Not shown, never guessed; the cause is logged so a server that stopped exposing them is not silent.
    console.warn('[chat-turn-limits] platform maximums unavailable:', extractGqlErrorCode(e) ?? 'error');
    return null;
  }
}

/**
 * portal#3037 (hadron-server#6103): save an Agent's or an App's lower chat turn limits. ONLY `chatTurnLimits` is sent: the object
 * replaces all seven, null (every field empty) clears them. A value of the wrong shape is refused before any request, against its field;
 * the server's gate decides who may write, and its BAD_USER_INPUT names the field (`extensions.field`), shown against that field.
 */
export async function saveChatTurnLimits(opts: {
  client: Pick<GraphQLClient, 'request'>;
  mutation: string;
  ref: string;
  subject: Subject;
  formData: () => Promise<FormData>;
}) {
  const { client, mutation, ref, subject } = opts;
  const notFound = subject === 'agent' ? 'AGENT_NOT_FOUND' : 'APP_NOT_FOUND';
  let fd: FormData;
  try {
    fd = await opts.formData();
  } catch {
    // A body that cannot be parsed is a 400 here, not a route error.
    return fail(400, { chatTurnLimitsError: t('chat-turn-limits.error.failed', 'Not saved. Try again.') });
  }
  const parsed = parseChatTurnLimitsForm(fd);
  if (!parsed.ok) return fail(400, { chatTurnLimitsFields: parsed.errors });
  try {
    await client.request(mutation, { ref, chatTurnLimits: parsed.value });
    return { chatTurnLimitsSaved: true as const };
  } catch (e: unknown) {
    // Only a recognised refusal came before any commit; anything else may have come after one (never "Not saved").
    if (!isDefiniteRefusal(e, [notFound])) return fail(502, { chatTurnLimitsError: t('chat-turn-limits.unconfirmed', 'Couldn’t confirm the save; checking…'), uncertain: true });
    const code = extractGqlErrorCode(e);
    if (code === 'FORBIDDEN') {
      return fail(403, { chatTurnLimitsError: subject === 'agent'
        ? t('chat-turn-limits.error.forbidden-agent', 'Only whoever manages this agent can change this.')
        : t('chat-turn-limits.error.forbidden-app', 'Only whoever manages this App can change this.') });
    }
    if (code === notFound) {
      return fail(404, { chatTurnLimitsError: subject === 'agent'
        ? t('chat-turn-limits.error.not-found-agent', 'This agent is not available to you.')
        : t('chat-turn-limits.error.not-found-app', 'This App is not available to you.') });
    }
    if (code === 'BAD_USER_INPUT') {
      const field = chatTurnLimitFieldOf(extractGqlErrorExtensions(e));
      if (field) return fail(400, { chatTurnLimitsFields: { [field]: t('chat-turn-limits.error.refused', 'Enter a whole number from 1 up to the platform maximum, or leave it empty.') } });
      return fail(400, { chatTurnLimitsError: extractGqlError(e, t('chat-turn-limits.error.failed', 'Not saved. Try again.'), ['BAD_USER_INPUT']) });
    }
    return fail(400, { chatTurnLimitsError: t('chat-turn-limits.error.failed', 'Not saved. Try again.') });
  }
}
