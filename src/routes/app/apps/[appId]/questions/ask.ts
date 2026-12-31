/**
 * portal#3761 — asking the App's first question by App (amalit-server#9706, hrn:node:hadronmemory.com:specs:cor:dmo:140:01). The server
 * makes the log "Questions" in the App's shared memory with the first question, and decides who may ask (write access to that memory):
 * nothing here guesses a permission. What it decides is whom the form is OFFERED to and what the form accepts. That an ask names exactly
 * one of logRef and appRef is the action's call itself (+page.server.ts), written out so the input-key gate reads it.
 */

/** The server's caps (amalit-server codec.ts: TITLE_MAX, LONG_TEXT_MAX), counted in characters, not UTF-16 units. */
export const ASK_TITLE_MAX = 300;
export const ASK_BACKGROUND_MAX = 20_000;

export type AskMemory = { id: string; urn: string; name: string };
export type AskFields = { title: string; background: string | null; logLoc: string | null };
/** What the form hands back after a refusal: exactly what was typed, so nothing is lost. */
export type AskValues = { title: string; background: string };
export type AskParse = { ok: true; value: AskFields } | { ok: false; values: AskValues };
/** One log the server named in QUESTION_LOG_AMBIGUOUS. `urn` is the App's own log read's, or null: never composed from a guess. */
export type AskChoice = { loc: string; name: string; urn: string | null };

const chars = (s: string) => [...s].length;
const field = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === 'string' ? v : '';
};

export function parseAskForm(form: FormData): AskParse {
  const rawTitle = field(form, 'title');
  const rawBackground = field(form, 'background');
  const values = { title: rawTitle, background: rawBackground };
  const title = rawTitle.trim();
  // The server takes a title of one line; a pasted line break is refused here, in the same words, rather than by the server.
  if (title === '' || /[\r\n]/.test(title) || chars(title) > ASK_TITLE_MAX) return { ok: false, values };
  const background = rawBackground.trim();
  if (chars(background) > ASK_BACKGROUND_MAX) return { ok: false, values };
  const logLoc = field(form, 'logLoc').trim();
  return { ok: true, value: { title, background: background === '' ? null : background, logLoc: logLoc === '' ? null : logLoc } };
}

/**
 * Gate condition 3: the form is offered to whoever can write the App's shared memory, by the scope's advisory `viewerCanWrite`. The
 * server's refusal stays the gate: with the scope or the shared memory unreadable the form is offered, and a refusal says why in words.
 */
export function askOffered(
  shared: AskMemory | null | 'failed',
  scope: readonly { memoryId: string; viewerCanWrite: boolean }[] | null,
): boolean {
  if (shared === null) return false;
  // A read that failed is not "no shared memory" (hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch): offer the form.
  if (shared === 'failed' || scope === null) return true;
  return scope.some((m) => m.memoryId === shared.id && m.viewerCanWrite === true);
}

/**
 * The logs a QUESTION_LOG_AMBIGUOUS refusal names (`extensions.logs`, each `{ loc, name }`), with the URN of the matching log in the
 * App's shared memory when the App's log read has it. A malformed entry is dropped, not rendered.
 */
export function ambiguousChoices(
  extensions: Record<string, unknown> | null,
  logs: readonly { urn: string; loc: string; memoryId: string }[] | null,
  sharedMemoryId: string,
): AskChoice[] {
  const listed = extensions?.logs;
  if (!Array.isArray(listed)) return [];
  const choices: AskChoice[] = [];
  for (const entry of listed) {
    if (!entry || typeof entry !== 'object') continue;
    const { loc, name } = entry as { loc?: unknown; name?: unknown };
    if (typeof loc !== 'string' || loc === '' || typeof name !== 'string') continue;
    const match = logs?.find((l) => l.memoryId === sharedMemoryId && l.loc === loc) ?? null;
    choices.push({ loc, name, urn: match?.urn ?? null });
  }
  return choices;
}
