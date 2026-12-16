import { readAiConfigChoice } from '$lib/server/llm/aiConfigChoice.js';
import { isClientKey, runChatTurn } from '$lib/server/llm/agentChatTurn.js';
import { CHAT_ERROR, publicChatError } from '$lib/server/llm/chatError.js';
import type { RequestHandler } from './$types';

/**
 * POST /api/agent-chat/turn
 * Body: { agentId: string, chatId: string, userMessage: string, clientKey: string, appId?, aiConfigChoice? }
 *
 * portal#2994: one turn, run by the server (`runChatTurn`, hadron-server#1418). The browser chooses `clientKey` per
 * send and sends the SAME key again only to recover a lost answer; the server then returns the stored turn without a
 * second model call. The portal never re-sends on its own.
 *
 * - An applied turn: 200 with the reply and its routing.
 * - A thrown refusal (nothing written): the refusal's own status and fixed copy; `retryAfterSeconds` / `retryable` when
 *   the server gave them.
 * - A returned FAILED for QUOTA_EXCEEDED: the server stored nothing (hadron-server#7007, portal#3421), so 429 with the
 *   code and no `partialTurn`. The page keeps the typed text; a resend is a new send with a new key.
 * - Any other returned FAILED / UNKNOWN, a turn still in flight, or a replay whose reply can no longer be shown: the
 *   user message IS stored, so 409 with `partialTurn: true` and the outcome's fixed copy. The page reloads and never refills the
 *   input (portal#916's path): a resend would store the message twice.
 *
 * `aiConfigChoice` (the user's pick, portal#1963) goes with the turn (hadron-server#6226). A choice the server refuses
 * writes nothing.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.token) return json({ error: 'Unauthorized' }, 401);

  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }
  // Blind review on #3052: valid JSON is not yet a body. `null`, an array, or a field of the wrong type is refused
  // here, before anything reaches the server.
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return json({ error: 'Invalid JSON body' }, 400);
  }
  const body = parsed as { agentId?: unknown; chatId?: unknown; userMessage?: unknown; clientKey?: unknown; aiConfigChoice?: unknown };
  if (!isNonEmptyString(body.agentId) || !isNonEmptyString(body.chatId) || !isNonEmptyString(body.userMessage)) {
    return json({ error: 'agentId, chatId, and userMessage are required' }, 400);
  }
  // A page loaded before portal#2994 sends no key: tell its reader what to do, in words, rather than a field error.
  if (body.clientKey === undefined) {
    return json({ error: CHAT_ERROR.pageOutdated, code: 'pageOutdated' }, 400);
  }
  if (!isClientKey(body.clientKey)) {
    return json({ error: 'clientKey must be 1 to 200 characters' }, 400);
  }

  const choice = readAiConfigChoice(body.aiConfigChoice);
  if (!choice.ok) {
    return json({ error: 'aiConfigChoice must be a config id or "default"' }, 400);
  }

  try {
    const outcome = await runChatTurn({
      token: locals.token,
      chatId: body.chatId,
      userMessage: body.userMessage,
      clientKey: body.clientKey,
      aiConfigChoice: choice.value,
    });
    if (outcome.kind === 'saved') {
      if (outcome.code === 'turnQuotaExceeded') return json({ error: outcome.message, code: outcome.code }, 429);
      return json({ error: outcome.message, code: outcome.code, partialTurn: true }, 409);
    }
    return json(outcome.turn, 200);
  } catch (e) {
    const safe = publicChatError(e);
    return json({
      error: safe.message,
      code: safe.code,
      ...(safe.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: safe.retryAfterSeconds }),
      ...(safe.retryable ? { retryable: true } : {}),
    }, safe.status);
  }
};

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v !== '';
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
