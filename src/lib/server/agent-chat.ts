import { AGENT_CHAT_PAGE_SIZE, hasOlderBefore, type AgentChatPage } from '$lib/agent-chat-window';
import { CHAT_HISTORY_QUERY, CHAT_SENT_BY_APP_NAME_QUERY } from '$lib/server/queries';
import type { ChatMessage, SentByAppMark } from '$lib/types';

interface HistoryClient {
  request<T>(document: string, variables?: Record<string, unknown>): Promise<T>;
}

type WireMark = { appId: string; forUserId: string };
type WireMessage = Omit<ChatMessage, 'sentByApp'> & { sentByApp?: unknown };

function wireMark(raw: unknown): WireMark | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { appId, forUserId } = raw as Record<string, unknown>;
  return typeof appId === 'string' && typeof forUserId === 'string' ? { appId, forUserId } : null;
}

/**
 * portal#3533: turn the server's `sentByApp { appId forUserId }` into what this viewer may see.
 *
 * The App's name is read with the viewer's own client (`app(ref:)`, `name` only), once per distinct App: the shared
 * read gate decides, so an App the viewer cannot read comes back null or refused, and either gives `appName: null`
 * (the caption says "an App", with no id). No join and no name remembered from another viewer's read. `forYou` is the
 * viewer's own id against the person's; the person's id and the App's id are dropped here, so neither reaches the
 * browser.
 */
async function markSentByApp(
  client: HistoryClient,
  rows: WireMessage[],
  viewerId: string | null,
): Promise<ChatMessage[]> {
  const marks = rows.map((r) => wireMark(r.sentByApp));
  const ids = [...new Set(marks.flatMap((m) => (m ? [m.appId] : [])))];
  const names = new Map<string, string | null>();
  await Promise.all(
    ids.map(async (ref) => {
      try {
        const { app } = await client.request<{ app: { name?: unknown } | null }>(CHAT_SENT_BY_APP_NAME_QUERY, { ref });
        names.set(ref, typeof app?.name === 'string' && app.name !== '' ? app.name : null);
      } catch {
        names.set(ref, null);
      }
    }),
  );
  return rows.map((row, i) => {
    const { sentByApp: _raw, ...rest } = row;
    const mark = marks[i];
    if (!mark) return rest;
    const out: SentByAppMark = {
      appName: names.get(mark.appId) ?? null,
      forYou: viewerId !== null && mark.forUserId === viewerId,
    };
    return { ...rest, sentByApp: out };
  });
}

/**
 * #793 — read one page of an agent chat: a newest-first window, oldest-first
 * order. The window size and the "is there more" rule live in
 * `$lib/agent-chat-window`, which the component shares.
 *
 * `beforeSeq` is the backward cursor (hadron-server#1116): strictly less than,
 * so the caller passes the oldest `seq` it already holds and gets the page
 * immediately preceding it. `null` reads the tail — the server treats null and
 * absent alike, so callers never have to build the variable set conditionally.
 *
 * The cursor NARROWS the candidate set and the window then takes the newest of
 * what remains, so the two compose rather than competing and paging never flips
 * which END a window comes from. Verified by hadron-server's
 * `resolvers.chatWindow.test.ts` — "walks the whole transcript without a gap or
 * a repeat", the property a scroll-up depends on and the one a positional
 * offset loses under concurrent writes.
 */
export async function loadAgentChatPage(
  client: HistoryClient,
  chatId: string,
  beforeSeq?: number | null,
  limit: number = AGENT_CHAT_PAGE_SIZE,
  viewerId: string | null = null,
): Promise<AgentChatPage> {
  const { chatHistory } = await client.request<{ chatHistory: WireMessage[] }>(
    CHAT_HISTORY_QUERY,
    { chatId, limit, beforeSeq: beforeSeq ?? null },
  );
  const messages = await markSentByApp(client, chatHistory ?? [], viewerId);
  return { messages, hasOlder: hasOlderBefore(messages, limit) };
}
