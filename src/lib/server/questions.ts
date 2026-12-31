import { fail, redirect, type ActionFailure } from '@sveltejs/kit';
import type { GraphQLClient } from 'graphql-request';
import { extractGqlError, extractGqlErrorCode } from '$lib/gql-error';
import { signinRedirectFor } from '$lib/server/session-action-guard';
import { parseExpectedRevision } from '$lib/node-revision';
import { questionRefusal, refusalNeedsReload } from '$lib/questions/refusal';
import { AMEND_QUESTION_MUTATION, ANSWER_QUESTION_MUTATION, QUESTION_BY_REF_QUERY, QUESTION_LOG_SIBLINGS_QUERY, RETRACT_QUESTION_ANSWER_MUTATION, WITHDRAW_QUESTION_MUTATION } from '$lib/server/queries';
import type { QuestionCardData, QuestionCardView } from '$lib/questions/types';
import type { TaskRead } from '$lib/agent-tasks/types';
import { t } from '$lib/i18n/t';

/** portal#2234: the card's read, three-way so a failed read is never an empty card. */
export async function loadQuestion(
  client: GraphQLClient,
  nodeId: string,
  viewer: { id: string | null; impersonating: boolean },
): Promise<TaskRead<QuestionCardView>> {
  try {
    const r = await client.request<{ question: QuestionCardData | null }>(QUESTION_BY_REF_QUERY, { ref: nodeId });
    // `null` is the server hiding an unreadable question; for a node the page
    // already loaded it cannot happen, so it is a failure, not an absence.
    if (!r.question) return { kind: 'failed' };
    return { kind: 'ok', value: { ...r.question, viewerId: viewer.id, impersonating: viewer.impersonating } };
  } catch (e) {
    console.warn('[question-card] read failed:', e);
    return { kind: 'failed' };
  }
}

/** One neighbour in the question log: enough to link to its page and name it. */
export type QuestionNeighbour = { code: string; title: string; href: string };
/**
 * Where a question sits among its log's UNANSWERED questions, for the page's Previous / Next. `position` is its place among them,
 * or null when it is answered (or withdrawn) itself; `total` counts them; `prev` / `next` are the nearest open ones before and after
 * it in the log; `advance` is where the page goes once this one is answered: the next open one, else the first.
 * `more` is true when the log holds more questions than the one page read (#3763): then `total` is what the page holds, a floor and not the
 * count, the label says so ("200+"), and Previous / Next / advance reach only the page, never a wrong question. So a question that sits past
 * the page, or a page whose questions are all answered with more behind it, gets no nav at all (null) rather than a nav that points the wrong way.
 */
export type QuestionNav = { position: number | null; total: number; more: boolean; prev: QuestionNeighbour | null; next: QuestionNeighbour | null; advance: QuestionNeighbour | null };

/** The page a question renders on: its node, in its memory. */
const questionHref = (n: { id: string; memoryId: string }) => `/app/memories/${n.memoryId}/nodes/${n.id}`;

/**
 * The question's place among its log's unanswered questions (oldest ask first). Navigation is a convenience: a failed read, or a
 * question not found in the page give null, and the page then shows no Previous / Next rather than a wrong one. So does a log with
 * nothing open besides this question. Never rejects, so a caller may start it early and await it later.
 */
export async function loadQuestionNav(client: GraphQLClient, logRef: string, nodeId: string): Promise<QuestionNav | null> {
  try {
    type Row = { id: string; code: string; title: string; state: string; node: { id: string; memoryId: string } | null };
    type Linked = Row & { node: { id: string; memoryId: string } };
    const r = await client.request<{ questions: { total: number; items: Row[] } }>(QUESTION_LOG_SIBLINGS_QUERY, { logRef, limit: 200 });
    const items = r.questions.items.filter((q): q is Linked => q.node != null);
    const i = items.findIndex((q) => q.node.id === nodeId);
    if (i < 0) return null;
    const isOpen = (q: Linked) => q.state === 'OPEN';
    const open = items.filter(isOpen);
    const others = open.filter((q) => q.node.id !== nodeId);
    if (others.length === 0) return null;
    const near = (q: Linked | undefined): QuestionNeighbour | null => (q ? { code: q.code, title: q.title, href: questionHref(q.node) } : null);
    const prev = near(items.slice(0, i).reverse().find(isOpen));
    const next = near(items.slice(i + 1).find(isOpen));
    const at = open.findIndex((q) => q.node.id === nodeId);
    return { position: at < 0 ? null : at + 1, total: open.length, more: r.questions.total > r.questions.items.length, prev, next, advance: next ?? near(others[0]) };
  } catch (e) {
    console.warn('[question-nav] read failed:', e);
    return null;
  }
}

export type QuestionActionKind = 'answerQuestion' | 'retractQuestionAnswer' | 'withdrawQuestion' | 'amendQuestion';
export type QuestionActionResult = { kind: QuestionActionKind; ok: boolean; message?: string; error?: string; reload?: boolean; question?: QuestionCardData; ref?: string; code?: string };

/** `code` is set for a known refusal only, so the list can tell a conflict from the rest (portal#3109). */
const refuse = (kind: QuestionActionKind, status: number, error: string, reload = false, ref?: string, code?: string): ActionFailure<QuestionActionResult> =>
  fail(status, { kind, ok: false, error, reload, ...(ref ? { ref } : {}), ...(code ? { code } : {}) });

type Ctx = { request: Request; params: { nodeId?: string; ref?: string }; locals: App.Locals; url: URL };

/**
 * portal#3091: a page with no node route (the "Waiting on me" list) names the question in the form, and wants the updated
 * question back so it can keep an answered row on screen. Every result then echoes the ref it was raised on, success or
 * refusal, so the page shows it on that question and never on whichever one is open when it arrives. The node page passes neither.
 */
export type QuestionActionOpts = { refFromForm?: boolean; returnQuestion?: boolean };

/**
 * The shared spine of the three question actions, in the order the issue pins:
 * sign-in, impersonation, then the form, then one mutation, then a known-codes-only
 * refusal map. `build` turns the parsed form into the mutation and its variables,
 * or an early refusal that makes no request.
 *
 * None of the three actions checks `canAct`, `viewerMayAnswer` or the asker: those only decide what
 * the card offers (QuestionCard.svelte). The server judges every write, so an asker's Withdraw and a
 * full-history Undo reach it and are refused or accepted there by typed code.
 */
async function run(
  kind: QuestionActionKind,
  ctx: Ctx,
  build: (f: { revision: number; optionKey: string | null; text: string | null; reason: string | null; title: string | null; background: string | null }) => { doc: string; field: string; vars: Record<string, unknown>; ok: string } | { error: string },
  client: (token: string) => GraphQLClient,
  opts: QuestionActionOpts = {},
) {
  const { request, params, locals, url } = ctx;
  if (!locals.token) throw redirect(303, signinRedirectFor(url));
  // A page that names the question in the form reads it first, so even the earliest refusal can say which question it is for.
  let form: FormData | null = opts.refFromForm ? await request.formData() : null;
  const echoed = form?.get('ref');
  const echo = typeof echoed === 'string' && echoed.trim() !== '' ? echoed.trim() : undefined;
  if (locals.impersonation) {
    return refuse(kind, 403, t('question.refusal.impersonation', 'Questions cannot be answered while impersonating.'), false, echo);
  }
  form ??= await request.formData();
  const formData = form;
  const str = (n: string) => {
    const v = formData.get(n);
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
  };
  const revision = parseExpectedRevision(formData.get('revision'));
  if (revision === null) return refuse(kind, 400, t('question.refusal.reload', 'Reload the page and try again.'), false, echo);
  const ref = opts.refFromForm ? str('ref') : (params.nodeId ?? null);
  if (ref === null) return refuse(kind, 400, t('question.refusal.reload', 'Reload the page and try again.'), false, echo);
  const built = build({ revision, optionKey: str('optionKey'), text: str('text'), reason: str('reason'), title: str('title'), background: str('background') });
  if ('error' in built) return refuse(kind, 400, built.error, false, echo);
  try {
    const res = await client(locals.token).request<Record<string, QuestionCardData | undefined>>(built.doc, { ref, ...built.vars });
    const question = opts.returnQuestion ? res?.[built.field] : undefined;
    return { kind, ok: true, message: built.ok, ...(question ? { question } : {}), ...(opts.refFromForm ? { ref } : {}) } satisfies QuestionActionResult;
  } catch (e) {
    const code = extractGqlErrorCode(e);
    const known = questionRefusal(code);
    if (known) return refuse(kind, known.status, known.text, refusalNeedsReload(code), echo, code ?? undefined);
    return refuse(kind, 500, extractGqlError(e, t('question.refusal.generic', 'The question could not be updated.'), [], { transport: 'fallback' }), false, echo);
  }
}

export const answerQuestionAction = (ctx: Ctx, client: (token: string) => GraphQLClient, opts?: QuestionActionOpts) =>
  run('answerQuestion', ctx, ({ revision, optionKey, text, reason }) => {
    if (!optionKey && !text) return { error: t('question.refusal.empty', 'Pick an option or write an answer.') };
    return {
      doc: ANSWER_QUESTION_MUTATION,
      field: 'answerQuestion',
      vars: { expectedRevision: revision, input: { ...(optionKey ? { optionKey } : {}), ...(text ? { text } : {}), ...(reason ? { reason } : {}), via: 'PORTAL' } },
      ok: optionKey ? t('question.status.answered', 'Answered {key}', { key: optionKey }) : t('question.status.answered-text', 'Answer sent'),
    };
  }, client, opts);

export const retractQuestionAnswerAction = (ctx: Ctx, client: (token: string) => GraphQLClient, opts?: QuestionActionOpts) =>
  run('retractQuestionAnswer', ctx, ({ revision, reason }) => ({
    doc: RETRACT_QUESTION_ANSWER_MUTATION,
    field: 'retractQuestionAnswer',
    vars: { expectedRevision: revision, via: 'PORTAL', ...(reason ? { reason } : {}) },
    ok: t('question.status.retracted', 'Answer taken back'),
  }), client, opts);

export const withdrawQuestionAction = (ctx: Ctx, client: (token: string) => GraphQLClient, opts?: QuestionActionOpts) =>
  run('withdrawQuestion', ctx, ({ revision, reason }) => {
    if (!reason) return { error: t('question.refusal.reason-required', 'Say why you are withdrawing it.') };
    return { doc: WITHDRAW_QUESTION_MUTATION, field: 'withdrawQuestion', vars: { expectedRevision: revision, reason }, ok: t('question.status.withdrawn', 'Question withdrawn') };
  }, client, opts);

/**
 * portal#3765: the asker's change to a private question before its first answer. The server refuses after one
 * (QUESTION_NOT_DECIDER for the asker, shown in words by the refusal map); the page offers it only while there is none.
 */
export const amendQuestionAction = (ctx: Ctx, client: (token: string) => GraphQLClient, opts?: QuestionActionOpts) =>
  run('amendQuestion', ctx, ({ revision, reason, title, background }) => {
    if (!reason) return { error: t('question.refusal.amend-reason-required', 'Say why you are changing it.') };
    if (!title && !background) return { error: t('question.refusal.amend-empty', 'Change the question or its details first.') };
    return {
      doc: AMEND_QUESTION_MUTATION,
      field: 'amendQuestion',
      vars: { expectedRevision: revision, reason, input: { ...(title ? { title } : {}), ...(background ? { background } : {}) } },
      ok: t('question.status.amended', 'Question changed'),
    };
  }, client, opts);
