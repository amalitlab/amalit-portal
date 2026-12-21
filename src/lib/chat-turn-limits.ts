import { t } from '$lib/i18n/t';

/**
 * portal#3037 (hadron-server#6103, hrn:node:hadronmemory.com:specs:cor:cht:020:01): an Agent and an App may each set lower values for seven
 * server-owned chat turn and judge limits. The lower of the two applies, under the platform maximum, and an unset side does not count
 * (QDE = A). The server owns the ranges and the maxima (`chatTurnLimitMaximums`); this file knows only the seven names, so a maximum
 * is never copied into portal code. `criterionChars` and `judgedReplyChars` stay unsettable and are not listed.
 *
 * portal#3511 (hrn:node:hadronmemory.com:specs:cor:cht:020:01): the server REPLACES the whole object on a save, so a save merges the person's edits over the stored one
 * (`mergeChatTurnLimitsForm`) and sends every other key back unchanged: dropping a stored key would silently raise that limit back to the platform maximum.
 * The server's validator accepts only the seven keys below (hadron-server#6103 left `criterionChars` and `judgedReplyChars` unsettable, and no server
 * change followed), so an object that still holds another key cannot be saved from here, and the save says which key (see `saveChatTurnLimits`).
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

/** The form field that carries the text a limit showed when the page loaded (set by the editor's submit, absent without script). */
export const wasField = (k: ChatTurnLimitKey) => `was.${k}`;

/** The limits the person changed: the text now differs from what it showed when the page loaded. Without a `was.*` field, every field counts as edited. */
export function editedChatTurnLimitKeys(fd: FormData): ChatTurnLimitKey[] {
  const text = (v: FormDataEntryValue | null) => (typeof v === 'string' ? v.trim() : '');
  return CHAT_TURN_LIMIT_KEYS.filter((k) => !fd.has(wasField(k)) || text(fd.get(k)) !== text(fd.get(wasField(k))));
}

export type MergedChatTurnLimits = { ok: true; /** The whole object the server replaces the setting with; null clears it, only when nothing at all is left. */ value: Record<string, unknown> | null } | { ok: false; errors: Partial<Record<ChatTurnLimitKey, string>> };

/** The save: the stored object with only the edited limits changed. Keys the portal does not offer, or does not know yet, are kept as stored. */
export function mergeChatTurnLimitsForm(fd: FormData, stored: unknown): MergedChatTurnLimits {
  const parsed = parseChatTurnLimitsForm(fd);
  if (!parsed.ok) return parsed;
  const base: Record<string, unknown> = stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...(stored as Record<string, unknown>) } : {};
  for (const k of editedChatTurnLimitKeys(fd)) {
    const v = parsed.value?.[k];
    if (v === undefined) delete base[k];
    else base[k] = v;
  }
  return { ok: true, value: Object.keys(base).length > 0 ? base : null };
}

/**
 * Whether two stored settings mean the same value (portal#3520): key order does not matter, and nothing set is the same however it is stored
 * (null or an empty object). Keys the portal does not offer count, since a save sends them back. Made for the flat objects of whole numbers the
 * server stores: nested keys are not sorted, `undefined` reads as null, and a number is not its text.
 */
export function sameChatTurnLimitSettings(a: unknown, b: unknown): boolean {
  const norm = (v: unknown) => {
    if (v === null || v === undefined) return 'null';
    if (typeof v !== 'object' || Array.isArray(v)) return JSON.stringify(v);
    const entries = Object.entries(v).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
    return entries.length === 0 ? 'null' : JSON.stringify(entries);
  };
  return norm(a) === norm(b);
}

/** The field a server BAD_USER_INPUT names (`extensions.field`), when it is one of the seven. The server raises it as the bare key (`Invalid chatTurnLimits.requestMs.` with `field: 'requestMs'`); `field: 'chatTurnLimits'` is the whole setting. */
export function chatTurnLimitFieldOf(ext: Record<string, unknown> | null): ChatTurnLimitKey | null {
  const f = ext?.field;
  return typeof f === 'string' && isKey(f) ? f : null;
}
