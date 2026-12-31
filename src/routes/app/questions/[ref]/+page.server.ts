import { error, redirect } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { extractGqlErrorCode } from '$lib/gql-error';
import { impersonationLabel } from '$lib/server/impersonation-label';
import { signinRedirectFor } from '$lib/server/session-action-guard';
import { PRIVATE_QUESTION_QUERY } from '$lib/server/queries';
import { amendQuestionAction, withdrawQuestionAction } from '$lib/server/questions';
import { t } from '$lib/i18n/t';
import type { QuestionCardData, QuestionCardView } from '$lib/questions/types';
import type { Actions, PageServerLoad } from './$types';

/**
 * portal#3765 (amalit-server#9712) — a question the viewer asked, read by its id, code or URN. It exists for a private question, which the
 * asker reads through the question operations and nowhere else: the server answers `node: null` for them, so there is no node page.
 *
 * - The read selects the card and never `node` (gate condition 1).
 * - Nothing here keeps the question: the response is `private, no-store`, there is no module-level copy, and neither a log line nor an
 *   error report carries its text, only that a read failed (condition 4).
 * - Someone who may not read it gets the server's `null`, shown as the one missing-question answer this page has: no word of "private"
 *   (condition 3). A read that failed is a failure, never a missing question.
 * - The asker never answers: there is no answer action here (condition 2). Amend and withdraw are the server's to refuse after the first answer.
 */
const missing = () => t('question.page.not-found', 'This question no longer exists, or you can no longer read it.');

export const load: PageServerLoad = async ({ params, locals, url, setHeaders }) => {
  if (!locals.token) throw redirect(303, signinRedirectFor(url));
  setHeaders({ 'cache-control': 'private, no-store' });
  const impersonating = await impersonationLabel(locals);
  let read: { question: QuestionCardData | null };
  try {
    read = await gqlClient(locals.token).request<{ question: QuestionCardData | null }>(PRIVATE_QUESTION_QUERY, { ref: params.ref });
  } catch (e) {
    // The server's own not-found, if it ever answers with the code instead of `null`, is the same 404 (condition 3).
    if (extractGqlErrorCode(e) === 'QUESTION_NOT_FOUND') throw error(404, missing());
    // Not the error object: a failed read can carry what was asked for.
    console.warn('[private-question] read failed');
    return { question: null, failed: true, impersonating };
  }
  if (!read.question) throw error(404, missing());
  const question: QuestionCardView = { ...read.question, viewerId: locals.user?.id ?? null, impersonating: !!locals.impersonation };
  return { question, failed: false, impersonating };
};

export const actions: Actions = {
  withdrawQuestion: (ev) => withdrawQuestionAction(ev, gqlClient, { refFromForm: true }),
  amendQuestion: (ev) => amendQuestionAction(ev, gqlClient, { refFromForm: true }),
};
