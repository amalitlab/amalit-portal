/**
 * portal#3761 — asking the App's first question by App (amalit-server#9706, hrn:node:hadronmemory.com:specs:cor:dmo:140:01). The server
 * makes the log "Questions" in the App's shared memory with the first question, and decides who may ask (write access to that memory):
 * nothing here guesses a permission. What it decides is whom the form is OFFERED to and what the form accepts. That an ask names exactly
 * one of logRef and appRef is the action's call itself (+page.server.ts), written out so the input-key gate reads it.
 */

/** The server's caps (amalit-server codec.ts: TITLE_MAX, LONG_TEXT_MAX), counted in characters, not UTF-16 units. */
export const ASK_TITLE_MAX = 300;
export const ASK_BACKGROUND_MAX = 20_000;

import { composeNodeUrn } from '$lib/urn/compose-node-urn';

export type AskMemory = { id: string; urn: string; name: string };
export type AskFields = { title: string; background: string | null; logLoc: string | null };
/** What the form hands back after a refusal: exactly what was typed, so nothing is lost. */
export type AskValues = { title: string; background: string };
/** `field` names what is wrong, the title first, so the refusal can say which (#3793). */
export type AskParse = { ok: true; value: AskFields } | { ok: false; values: AskValues; field: 'title' | 'background' };
/** The shared memory read, as a tagged answer: `memory: null` is the server saying there is none, `failed` is no answer at all (#3793). */
export type AskMemoryRead = { kind: 'ok'; memory: AskMemory | null } | { kind: 'failed' };
/** One log the server named in QUESTION_LOG_AMBIGUOUS. `urn` is its address in the App's shared memory, the one the re-ask sends, or null
 * when the shared memory could not be read. */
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
  if (title === '' || /[\r\n]/.test(title) || chars(title) > ASK_TITLE_MAX) return { ok: false, values, field: 'title' };
  const background = rawBackground.trim();
  if (chars(background) > ASK_BACKGROUND_MAX) return { ok: false, values, field: 'background' };
  const logLoc = field(form, 'logLoc').trim();
  return { ok: true, value: { title, background: background === '' ? null : background, logLoc: logLoc === '' ? null : logLoc } };
}

/**
 * Gate condition 3: the form is offered to whoever can write the App's shared memory, by the scope's advisory `viewerCanWrite`. The
 * server's refusal stays the gate: with the scope or the shared memory unreadable the form is offered, and a refusal says why in words.
 */
export function askOffered(
  shared: AskMemoryRead,
  scope: readonly { memoryId: string; viewerCanWrite: boolean }[] | null,
): boolean {
  // A read that failed is not "no shared memory" (hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch): offer the form.
  if (shared.kind === 'failed') return true;
  const memory = shared.memory;
  if (memory === null) return false;
  if (scope === null) return true;
  return scope.some((m) => m.memoryId === memory.id && m.viewerCanWrite === true);
}

/** A loc as the server names one: segments without spaces, joined by single colons. No `::`, so nothing reads as another memory. */
const LOC = /^[^\s:]+(?::[^\s:]+)*$/;

/**
 * #3768 BLIND: the log picked from the ambiguous list, addressed by its URN in the App's shared memory. Composed, not looked up in the
 * portal's own log read: that read can omit a log the server counts (on the page that offers the ask it lists nothing), and then every
 * re-ask was refused. Under the shared memory's URN the address cannot name a log anywhere else; the server decides whether it is a log
 * the person may ask in (QUESTION_LOG_NOT_FOUND otherwise). Null for a loc that could not be a log's.
 */
export function logRefIn(memoryUrn: string, loc: string): string | null {
  return LOC.test(loc) ? composeNodeUrn(memoryUrn, loc) : null;
}

/**
 * The logs a QUESTION_LOG_AMBIGUOUS refusal names (`extensions.logs`, each `{ loc, name }`), each with the URN the re-ask will send.
 * A malformed entry, or a loc that could not be a log's, is dropped, not rendered.
 */
export function ambiguousChoices(extensions: Record<string, unknown> | null, sharedMemoryUrn: string | null): AskChoice[] {
  const listed = extensions?.logs;
  if (!Array.isArray(listed)) return [];
  const choices: AskChoice[] = [];
  for (const entry of listed) {
    if (!entry || typeof entry !== 'object') continue;
    const { loc, name } = entry as { loc?: unknown; name?: unknown };
    if (typeof loc !== 'string' || !LOC.test(loc) || typeof name !== 'string') continue;
    choices.push({ loc, name, urn: sharedMemoryUrn ? logRefIn(sharedMemoryUrn, loc) : null });
  }
  return choices;
}
