/**
 * portal#1963: the chatbot dropdown's options, from the server's list
 * (hadron-server#3957, chatAiConfigChoices) and the masked config read the
 * page already makes (resolveAiServiceConfigs).
 *
 * The list says WHICH configs a chat may choose; only the config read says
 * whether THIS runtime can call one (its endpoint, and whether a key reaches
 * the session). A config the portal can't run yet is kept, with a short reason,
 * never hidden (the issue's ask 3). Fields are copied one by one, so nothing
 * from the config read (key preview, endpoint, params) can ride along.
 */
import type { GraphQLClient } from 'graphql-request';
import { runtimeUnavailableReason, type ChatAiChoiceOption } from '$lib/chat-ai-choice';
import { extractGqlErrorCode as chatbotErrorCode } from '$lib/gql-error';
import { CHAT_AI_CONFIG_CHOICES_QUERY } from '$lib/server/queries';
import { readAllOffsetPages, type OffsetPage } from '$lib/server/offset-pages';

/** One entry of `chatAiConfigChoices`, as selected. */
export type ChatAiChoiceRow = {
  value: string;
  name: string;
  provider: string | null;
  model: string | null;
  isDefault: boolean;
  isAppChatbotConfig: boolean;
};

/** The fields of a masked config read this module looks at. */
export type ChatAiConfigRuntimeRow = {
  id: string;
  provider: string;
  effectiveEndpoint?: string | null;
  hasApiKey?: boolean | null;
  /** Carried by the masked read the page passes in; never looked at, never copied. */
  apiKeyPreview?: string | null;
};

function unavailableReason(row: ChatAiChoiceRow, configs: readonly ChatAiConfigRuntimeRow[] | null): string | null {
  if (row.isDefault || !configs) return null;
  const config = configs.find((c) => c.id === row.value);
  // `hasApiKey` is the masked read's flag; the key itself is never read here.
  return config ? runtimeUnavailableReason({ id: config.id, provider: config.provider, effectiveEndpoint: config.effectiveEndpoint, hasApiKey: config.hasApiKey }) : null;
}

export function chatAiChoiceOptions(
  choices: readonly ChatAiChoiceRow[],
  configs: readonly ChatAiConfigRuntimeRow[] | null,
): ChatAiChoiceOption[] {
  return choices.map((row) => ({
    value: row.value,
    name: row.name,
    provider: row.provider ?? null,
    model: row.model ?? null,
    isDefault: row.isDefault,
    isAppChatbotConfig: row.isAppChatbotConfig,
    unavailableReason: unavailableReason(row, configs),
  }));
}

/**
 * portal#3735: what a chat of the App may choose its AI config from, read through `chatAiConfigChoicesPage` to the end. `null` when the
 * list could not be read (the viewer is not a member, or any page failed): no dropdown, the chat runs `default`, as before. A page that
 * fails gives null, never a shorter dropdown.
 */
export async function readChatAiConfigChoices(client: GraphQLClient, appRef: string): Promise<ChatAiChoiceRow[] | null> {
  try {
    const all = await readAllOffsetPages<ChatAiChoiceRow>(async (limit, offset) =>
      (await client.request<{ chatAiConfigChoicesPage: OffsetPage<ChatAiChoiceRow> }>(CHAT_AI_CONFIG_CHOICES_QUERY, { appRef, limit, offset })).chatAiConfigChoicesPage);
    return all?.items ?? [];
  } catch (e) {
    console.warn(`[chat-ai-choices] list failed for ${appRef}:`, chatbotErrorCode(e) ?? 'error');
    return null;
  }
}
