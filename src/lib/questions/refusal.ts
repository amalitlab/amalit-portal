import { t } from '$lib/i18n/t';

/**
 * portal#2234 — the refusals a question write can come back with, keyed by the
 * server's typed code (hadron-server#4427). Known codes only
 * (hrn:node:hadronmemory.com:hadron-portal:review:clienterror-map-known-codes-only):
 * the text is the portal's own, never the server's message. `null` for an
 * unknown code, so the caller falls back to the generic text with the request id.
 *
 * Mapped: every code schema/schema.graphql documents on the three mutations. `answerQuestion`
 * lists NODE_WRITE_CONFLICT, QUESTION_FORBIDDEN, QUESTION_IMPERSONATION_REFUSED, QUESTION_INVALID,
 * QUESTION_LOG_NOT_FOUND, QUESTION_NOT_DECIDER, QUESTION_NOT_FOUND, QUESTION_UNKNOWN_OPTION and
 * QUESTION_WITHDRAWN; `retractQuestionAnswer` adds QUESTION_NOT_ANSWERED; `withdrawQuestion`
 * documents no code of its own. Plain FORBIDDEN is mapped too (the platform's own refusal, not
 * documented on these mutations), and an unlisted code takes the generic text with the request id.
 */
export type QuestionRefusal = { text: string; status: number };

export function questionRefusal(code: string | null | undefined): QuestionRefusal | null {
  switch (code) {
    case 'NODE_WRITE_CONFLICT':
      return { status: 409, text: t('question.refusal.conflict', 'This question changed since you opened it. It has been reloaded: check it and answer again.') };
    case 'QUESTION_NOT_DECIDER':
      return { status: 403, text: t('question.refusal.not-decider', "Only one of this question's deciders can do that, acting as themselves.") };
    case 'QUESTION_IMPERSONATION_REFUSED':
      return { status: 403, text: t('question.refusal.impersonation', 'Questions cannot be answered while impersonating.') };
    case 'QUESTION_UNKNOWN_OPTION':
      return { status: 409, text: t('question.refusal.unknown-option', 'That option is no longer part of this question. It has been reloaded.') };
    case 'QUESTION_NOT_ANSWERED':
      return { status: 409, text: t('question.refusal.not-answered', 'There is no answer to take back.') };
    case 'QUESTION_WITHDRAWN':
      return { status: 409, text: t('question.refusal.withdrawn', 'This question was withdrawn.') };
    case 'QUESTION_INVALID':
      return { status: 400, text: t('question.refusal.invalid', 'The answer could not be recorded. Reload the question and check it.') };
    case 'QUESTION_NOT_FOUND':
      return { status: 404, text: t('question.refusal.not-found', 'This question no longer exists, or you can no longer read it.') };
    case 'QUESTION_FORBIDDEN':
      return { status: 403, text: t('question.refusal.forbidden', 'You cannot do that on this question.') };
    // portal#3769 (amalit-server#9710): the server tells a non-manager NOT_MEMBER where it said CANNOT_WRITE, one message for both.
    // The old code stays mapped for an older server. No question was made, so the card does not reload.
    case 'QUESTION_ASSIGNEE_NOT_MEMBER':
    case 'QUESTION_ASSIGNEE_CANNOT_WRITE':
      return { status: 400, text: t('question.refusal.assignee', 'That person cannot be asked this. They must be a member of the App who can write this memory.') };
    case 'QUESTION_LOG_NOT_FOUND':
      return { status: 404, text: t('question.refusal.log-not-found', "This question's log no longer exists, or you can no longer read it.") };
    case 'QUESTION_PRIVATE_ASKER_REFUSED':
      return { status: 403, text: t('question.refusal.private-asker', 'Only a member of the App, or a worker acting for one, can ask a member privately. An App key, a run or an Agent session cannot.') };
    case 'QUESTION_PRIVATE_UNAVAILABLE':
      return { status: 409, text: t('question.refusal.private-unavailable', 'This member cannot be asked privately right now. Ask in the App’s shared log, or ask them to set up their space in the App first.') };
    case 'FORBIDDEN':
      return { status: 403, text: t('question.refusal.forbidden', 'You cannot do that on this question.') };
    default:
      return null;
  }
}

/** The codes after which the card must re-read, so it shows the current revision. */
export function refusalNeedsReload(code: string | null | undefined): boolean {
  return (
    code === 'NODE_WRITE_CONFLICT' ||
    code === 'QUESTION_UNKNOWN_OPTION' ||
    code === 'QUESTION_WITHDRAWN' ||
    code === 'QUESTION_NOT_ANSWERED' ||
    code === 'QUESTION_NOT_FOUND'
  );
}

/**
 * portal#2237 — the refusals `createQuestionLog` can come back with (hadron-server#4425), keyed by typed code, known codes only; the text
 * is the portal's own. The server decides who may create a log, so QUESTION_FORBIDDEN is shown, not pre-empted.
 */
export function questionLogRefusal(code: string | null | undefined): QuestionRefusal | null {
  switch (code) {
    case 'QUESTION_FORBIDDEN':
      return { status: 403, text: t('question.log.refusal.forbidden', 'Only a manager of that memory or an owner of this App can set up questions, and only whoever manages this App can name its first deciders.') };
    case 'QUESTION_DECIDER_NOT_ELIGIBLE':
      return { status: 400, text: t('question.log.refusal.decider', 'One of the people you chose cannot write that memory, so they cannot decide there. Give them write access first, or leave them out.') };
    case 'QUESTION_LOG_EXISTS':
      return { status: 409, text: t('question.log.refusal.exists', "That memory already has, or once had, a node at 'questions'. Choose another memory.") };
    case 'QUESTION_NO_DECIDERS':
      return { status: 409, text: t('question.log.refusal.no-deciders', 'No one is chosen to decide this App’s questions. Choose at least one person, or ask a manager of the App to choose who decides.') };
    case 'QUESTION_DECIDERS_ARE_APP_WIDE':
      return { status: 409, text: t('question.log.refusal.app-wide', 'The deciders are one list for the whole App. Change that list, not the log’s.') };
    case 'QUESTION_LOG_ENCRYPTED':
      return { status: 400, text: t('question.log.refusal.encrypted', 'An encrypted memory cannot hold a question log.') };
    case 'QUESTION_LOG_MIRRORED':
      return { status: 400, text: t('question.log.refusal.mirrored', 'A memory mirrored from Git cannot hold a question log.') };
    case 'QUESTION_LOG_SYSTEM_MEMORY':
    case 'QUESTION_LOG_ANONYMOUS_MEMORY':
      return { status: 400, text: t('question.log.refusal.not-own', 'That memory cannot hold a question log. Choose one of the App’s own memories.') };
    default:
      return null;
  }
}

/**
 * portal#3761 — the refusals `askQuestion` can come back with when the App's first question is asked by App (amalit-server#9706), keyed
 * by typed code, known codes only; the text is the portal's own. Who may ask is the server's to decide (write access to the App's shared
 * memory), so QUESTION_FORBIDDEN is shown, not pre-empted. QUESTION_LOG_NOT_FOUND is how the server answers someone with no part in the
 * App, so it reads exactly as any other miss: the portal adds no oracle the server withholds.
 */
export function askRefusal(code: string | null | undefined): QuestionRefusal | null {
  switch (code) {
    case 'QUESTION_FORBIDDEN':
    case 'FORBIDDEN':
      return { status: 403, text: t('question.ask.refusal.forbidden', 'You need write access to the App’s shared memory to ask here.') };
    case 'QUESTION_IMPERSONATION_REFUSED':
      return { status: 403, text: t('question.ask.refusal.impersonation', 'Questions cannot be asked while impersonating.') };
    case 'QUESTION_NO_DECIDERS':
      return { status: 409, text: t('question.ask.refusal.no-deciders', 'No one is chosen to decide this App’s questions, and the App has no owner who could. A manager of the App must choose who decides first.') };
    case 'QUESTION_LOG_AMBIGUOUS':
      return { status: 409, text: t('question.ask.refusal.ambiguous', 'This App already has other question logs. Choose the one to ask in.') };
    case 'QUESTION_APP_NO_SHARED_MEMORY':
      return { status: 409, text: t('question.ask.refusal.no-shared-memory', 'This App has no shared memory to hold its questions. A manager of the App must give it one first.') };
    case 'QUESTION_LOG_EXISTS':
      return { status: 409, text: t('question.ask.refusal.exists', 'The place for the App’s question log in its shared memory is already taken, so the first question cannot start one there. A manager of that memory must clear it first.') };
    case 'QUESTION_LOG_ENCRYPTED':
    case 'QUESTION_LOG_MIRRORED':
    case 'QUESTION_LOG_SYSTEM_MEMORY':
    case 'QUESTION_LOG_ANONYMOUS_MEMORY':
      return { status: 400, text: t('question.ask.refusal.memory', 'The App’s shared memory cannot hold a question log.') };
    case 'QUESTION_INVALID':
      return { status: 400, text: t('question.ask.refusal.invalid', 'Write the question on one line, in at most 300 characters.') };
    case 'QUESTION_LOG_NOT_FOUND':
    case 'QUESTION_NOT_FOUND':
      return { status: 404, text: t('question.ask.refusal.not-found', 'That couldn’t be found, or you can no longer read it.') };
    default:
      return null;
  }
}

/**
 * portal#3756 (amalit-server#9655) — the refusals changing the App's default deciders and renaming a log come back with, known codes
 * only. The server decides who may (whoever manages the App), so QUESTION_FORBIDDEN is shown, not pre-empted.
 */
export function questionSettingsRefusal(code: string | null | undefined): QuestionRefusal | null {
  switch (code) {
    case 'QUESTION_FORBIDDEN':
    case 'FORBIDDEN':
      return { status: 403, text: t('question.settings.refusal.forbidden', 'Only whoever manages this App, signed in as themselves, can change who decides.') };
    case 'QUESTION_DECIDER_NOT_ELIGIBLE':
      return { status: 400, text: t('question.settings.refusal.not-eligible', 'One of the people you chose cannot decide. Choose someone else.') };
    case 'QUESTION_IMPERSONATION_REFUSED':
      return { status: 403, text: t('question.settings.refusal.impersonation', 'This cannot be changed while impersonating.') };
    case 'QUESTION_INVALID':
      return { status: 400, text: t('question.settings.refusal.invalid', 'That could not be saved. Check what you entered.') };
    case 'QUESTION_LOG_NOT_FOUND':
      return { status: 404, text: t('question.settings.refusal.log-not-found', 'This question log no longer exists, or you can no longer read it.') };
    case 'NODE_WRITE_CONFLICT':
      return { status: 409, text: t('question.settings.refusal.conflict', 'Someone changed it. Reload and try again.') };
    default:
      return null;
  }
}

/**
 * portal#3775: renaming a question log. The same refusals as the App's settings, except the two that read wrongly for a rename: a person
 * who may not rename is told who may (a manager of the memory or an owner of the App, as when setting questions up), and a stale revision
 * says to save again, because the page has already reloaded with the current name and revision.
 */
export function questionRenameRefusal(code: string | null | undefined): QuestionRefusal | null {
  switch (code) {
    case 'QUESTION_FORBIDDEN':
    case 'FORBIDDEN':
      return { status: 403, text: t('question.rename.refusal.forbidden', 'Only a manager of the log’s memory or an owner of this App can rename its question log.') };
    case 'NODE_WRITE_CONFLICT':
      return { status: 409, text: t('question.rename.refusal.conflict', 'Someone else changed it. Save again to replace it.') };
    default:
      return questionSettingsRefusal(code);
  }
}
