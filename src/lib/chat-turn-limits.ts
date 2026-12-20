import { t } from '$lib/i18n/t';

/**
 * portal#3037 (hadron-server#6103, hrn:node:hadronmemory.com:specs:cor:cht:020:01): an Agent and an App may each set lower values for seven
 * server-owned chat turn and judge limits. The lower of the two applies, under the platform maximum, and an unset side does not count
 * (QDE = A). The server owns the ranges and the maxima (`chatTurnLimitMaximums`); this file knows only the seven names, so a maximum
 * is never copied into portal code. `criterionChars` and `judgedReplyChars` stay unsettable and are not listed.
 */
export const CHAT_TURN_LIMIT_KEYS = [
  'inputChars', 'historyMessages', 'historyChars', 'outputTokens', 'judgeOutputTokens', 'modelCallMs', 'requestMs',
] as const;
export type ChatTurnLimitKey = (typeof CHAT_TURN_LIMIT_KEYS)[number];
export type ChatTurnLimits = Partial<Record<ChatTurnLimitKey, number>>;

const isKey = (k: string): k is ChatTurnLimitKey => (CHAT_TURN_LIMIT_KEYS as readonly string[]).includes(k);

/** What the server's JSON holds, narrowed to the seven keys with a positive whole number. Anything else is left out, never shown. */
export function readChatTurnLimits(raw: unknown): ChatTurnLimits {
  const out: ChatTurnLimits = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (isKey(k) && typeof v === 'number' && Number.isInteger(v) && v >= 1) out[k] = v;
  }
  return out;
}

export type ChatTurnLimitsParse =
  | { ok: true; /** The object the server replaces the setting with; null when every field is empty (clears it). */ value: ChatTurnLimits | null }
  | { ok: false; errors: Partial<Record<ChatTurnLimitKey, string>> };

const invalid = () => t('chat-turn-limits.error.invalid', 'Enter a whole number of 1 or more, or leave it empty.');

/** An empty field is unset. A value is ASCII digits only: no sign, fraction, exponent, separator or full-width digit. The server's range check stays the authority. */
export function parseChatTurnLimitsForm(fd: FormData): ChatTurnLimitsParse {
  const value: ChatTurnLimits = {};
  const errors: Partial<Record<ChatTurnLimitKey, string>> = {};
  for (const key of CHAT_TURN_LIMIT_KEYS) {
    const raw = fd.get(key);
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (text === '') continue;
    const n = /^[0-9]{1,15}$/.test(text) ? Number(text) : NaN;
    if (Number.isSafeInteger(n) && n >= 1) value[key] = n;
    else errors[key] = invalid();
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: Object.keys(value).length > 0 ? value : null };
}

/** The field a server BAD_USER_INPUT names (`extensions.field`), when it is one of the seven. */
export function chatTurnLimitFieldOf(ext: Record<string, unknown> | null): ChatTurnLimitKey | null {
  const f = ext?.field;
  return typeof f === 'string' && isKey(f) ? f : null;
}
