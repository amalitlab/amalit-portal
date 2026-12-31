import { error, fail, redirect } from '@sveltejs/kit';
import { impersonationLabel } from '$lib/server/impersonation-label';
import { gqlClient } from '$lib/server/api';
import { loadTasksApp, loadWriteCandidates } from '$lib/server/agent-tasks';
import { extractGqlError, extractGqlErrorCode, extractGqlErrorExtensions } from '$lib/gql-error';
import { readAppQuestionLogs, readAppQuestions } from '$lib/server/app-questions';
import { APP_QUESTIONS_SHARED_MEMORY_QUERY, ASK_QUESTION_MUTATION, CREATE_QUESTION_LOG_MUTATION, RENAME_QUESTION_LOG_MUTATION, SET_APP_QUESTION_DECIDERS_MUTATION } from '$lib/server/queries';
import { readAppQuestionDeciders } from '$lib/server/app-question-deciders';
import { signinRedirectFor } from '$lib/server/session-action-guard';
import { askRefusal, questionLogRefusal, questionRenameRefusal, questionSettingsRefusal } from '$lib/questions/refusal';
import { t } from '$lib/i18n/t';
import { readAppMemoryScope } from '../app-memories';
import { parseQuestionsFilter, questionsHref, questionsNavigation, questionsServerArgs } from './filters';
import { LOG_LOC, LOG_NAME, parseSetupForm, setupDeciderChoices, setupMemoryChoices } from './setup';
import { ASK_BACKGROUND_MAX, ambiguousChoices, askOffered, logRefIn, parseAskForm, type AskChoice, type AskMemory, type AskMemoryRead, type AskValues } from './ask';
import type { Actions, PageServerLoad } from './$types';

/**
 * portal#2235 (Questions P2) — the App's Questions sub-route. A sub-route of its own, like Tasks and Tickers, so a question
 * read that refuses a non-participant (APP_NOT_FOUND) can never reach the App page's loader. A row links to the question's own page,
 * where the card answers it. portal#2237 (P4) adds the one write here: setting up the App's question log.
 */
const viewerOf = (locals: App.Locals) => ({ id: locals.user?.id ?? null, name: locals.user?.name ?? locals.user?.email ?? null });

/**
 * portal#3761: the App's shared memory, where an ask by App puts its log. `memory: null` when the server answers there is none (or none the
 * viewer can read); `failed` when the read itself failed, which is not an answer (#3793: a tagged answer, not a string beside a null).
 */
async function readAskMemory(client: ReturnType<typeof gqlClient>, appId: string): Promise<AskMemoryRead> {
  try {
    const r = await client.request<{ app: { id: string; sharedMemory: AskMemory | null } | null }>(APP_QUESTIONS_SHARED_MEMORY_QUERY, { ref: appId });
    return { kind: 'ok', memory: r.app?.sharedMemory ?? null };
  } catch (e) {
    console.warn(`[questions] shared memory read for ${appId} failed:`, e);
    return { kind: 'failed' };
  }
}

export const load: PageServerLoad = async ({ params, locals, url, parent }) => {
  const client = gqlClient(locals.token);

  // The App's header comes first and alone: a missing App is a 404 whatever the question read would have said.
  const app = await loadTasksApp(client, params.appId);
  if (!app) throw error(404, 'App not found');

  const { filter, malformed, rewrite, canonical } = parseQuestionsFilter(url.searchParams);
  if (!canonical) {
    const target = new URL(url);
    for (const key of malformed) target.searchParams.delete(key);
    for (const [key, value] of Object.entries(rewrite)) target.searchParams.set(key, value);
    // #1738 (Refs #1394): wait for the app layout's active-org cookie write before redirecting.
    await parent();
    throw redirect(303, target.pathname + target.search);
  }

  const viewer = viewerOf(locals);
  const basePath = `/app/apps/${app.id}/questions`;
  const [questions, candidates, logs, appDeciders] = await Promise.all([
    readAppQuestions(client, app.id, questionsServerArgs(filter, viewer.id)),
    loadWriteCandidates(client, app.id),
    // Every page: the log lines above the list say who decides, and an empty list needs to know whether there is a log at all.
    readAppQuestionLogs(client, app.id),
    // portal#3756: the App's one list of default deciders, and whether the viewer manages the App.
    readAppQuestionDeciders(client, app.id),
  ]);
  const people = { people: candidates.people, withheld: candidates.peopleWithheld === true, failed: candidates.peopleFailed === true };

  // The forms are for an App with no log, so only then are the memory scope and the shared memory read. Both are reads: opening the
  // page never makes a log or a list of deciders (portal#3761, gate condition 1); only the ask does.
  const empty = logs.kind === 'ok' && logs.value.length === 0 && viewer.id !== null;
  const [scope, sharedMemory] = empty ? await Promise.all([readAppMemoryScope(client, app.id), readAskMemory(client, app.id)]) : [null, null];
  const setup = empty && viewer.id
    ? {
        memories: setupMemoryChoices(scope),
        deciders: setupDeciderChoices(people, { id: viewer.id, name: viewer.name }),
        viewer: { id: viewer.id, name: viewer.name, handle: null },
      }
    : null;
  // portal#3761: the first question, asked by App, for whoever can write the App's shared memory (the server's refusal is the gate).
  const ask = empty && sharedMemory && askOffered(sharedMemory, scope) ? { memory: sharedMemory.kind === 'ok' ? sharedMemory.memory : null } : null;

  return {
    app,
    filter,
    viewerId: viewer.id,
    questions,
    logs,
    appDeciders,
    // Only the people: `peopleWithheld` means the server withheld the member list, which is not an App with no members.
    people,
    setup,
    ask,
    // #3793: the page a successful ask lands on says so (and says when the filter may hide the question).
    justAsked: url.searchParams.get('asked') === '1',
    navigation: questions.kind === 'ok' ? questionsNavigation(basePath, filter, questions.value.items.length, questions.value.total) : null,
    impersonating: await impersonationLabel(locals),
  };
};

type Submitted = { memoryId: string; deciders: string[] };
/** A refusal hands the submitted choices back, so the form keeps them instead of resetting. */
const refuse = (status: number, error: string, values?: Submitted) => fail(status, { createLog: { error, values } });
const submittedOf = (form: FormData): Submitted => ({
  memoryId: typeof form.get('memoryId') === 'string' ? (form.get('memoryId') as string) : '',
  deciders: form.getAll('deciders').filter((v): v is string => typeof v === 'string'),
});

const DECIDERS_MAX = 20;
const NAME_MAX = 300;
const text = (form: FormData, key: string) => (typeof form.get(key) === 'string' ? (form.get(key) as string) : '');

/**
 * portal#3761: a refused ask hands back what was typed, the code (so the page can link where it must) and, when ambiguous, the logs, and
 * the shared memory to link to when the server named none usable.
 */
const refuseAsk = (status: number, error: string, values: AskValues, extra: { code?: string | null; choices?: AskChoice[]; memoryId?: string | null } = {}) =>
  fail(status, { ask: { error, values, code: extra.code ?? null, choices: extra.choices ?? null, memoryId: extra.memoryId ?? null } });
const refuseAskAs = (code: string, values: AskValues) => {
  const known = askRefusal(code)!;
  return refuseAsk(known.status, known.text, values, { code });
};

export const actions: Actions = {
  /**
   * portal#3761 (amalit-server#9706): ask the App's first question. By App (`appRef`) from the empty page; by log (`logRef`) only when the
   * person picked one from the ambiguous list, and then only a log the App's own read finds in its shared memory. The server decides who
   * may ask and makes the log with the first question; every refusal is shown in the portal's own words.
   */
  askQuestion: async ({ request, params, locals, url }) => {
    if (!locals.token) throw redirect(303, signinRedirectFor(url));
    const formData = await request.formData();
    const parsed = parseAskForm(formData);
    const values: AskValues = parsed.ok ? { title: String(formData.get('title') ?? ''), background: String(formData.get('background') ?? '') } : parsed.values;
    if (locals.impersonation) return refuseAsk(403, t('question.ask.refusal.impersonation', 'Questions cannot be asked while impersonating.'), values);
    if (!parsed.ok && parsed.field === 'background') {
      return refuseAsk(400, t('question.ask.refusal.details-too-long', 'The details are too long. Write at most {max} characters.', { max: ASK_BACKGROUND_MAX.toLocaleString('en-US') }), values);
    }
    if (!parsed.ok) return refuseAsk(400, t('question.ask.refusal.invalid', 'Write the question on one line, in at most 300 characters.'), values);
    const client = gqlClient(locals.token);

    let logRef: string | null = null;
    if (parsed.value.logLoc !== null) {
      // #3768 BLIND: by the log's URN in the shared memory, not by the portal's own log read, which can omit a log the server counts.
      const shared = await readAskMemory(client, params.appId);
      if (shared.kind === 'failed') return refuseAsk(503, t('question.ask.refusal.log-unchecked', 'Couldn’t check that log. Reload the page and ask again.'), values);
      if (shared.memory === null) return refuseAskAs('QUESTION_APP_NO_SHARED_MEMORY', values);
      logRef = logRefIn(shared.memory.urn, parsed.value.logLoc);
      if (logRef === null) return refuseAskAs('QUESTION_LOG_NOT_FOUND', values);
    }

    try {
      // Gate condition 2: exactly one of logRef and appRef. By App unless the person picked a log from the ambiguous list, and then by
      // that log's URN in the shared memory (composed above), never the App as well. Written out here so the input-key gate reads it.
      const { title, background } = parsed.value;
      const input = { title, ...(background !== null ? { background } : {}) };
      await client.request<unknown, { logRef?: string; appRef?: string; input: typeof input }>(ASK_QUESTION_MUTATION, { ...(logRef !== null ? { logRef } : { appRef: params.appId }), input });
    } catch (e) {
      const code = extractGqlErrorCode(e);
      const known = askRefusal(code);
      if (known && code === 'QUESTION_LOG_AMBIGUOUS') {
        const read = await readAskMemory(client, params.appId);
        const shared = read.kind === 'ok' ? read.memory : null;
        const choices = ambiguousChoices(extractGqlErrorExtensions(e), shared?.urn ?? null);
        // #3768 BLIND: with no usable list, "Choose the one" would offer nothing to choose: say so, and point at the shared memory.
        if (choices.length === 0) {
          const text = t('question.ask.refusal.ambiguous-unlisted', 'This App already has other question logs, but they couldn’t be listed here to choose from.');
          return refuseAsk(known.status, text, values, { code, choices, memoryId: shared?.id ?? null });
        }
        return refuseAsk(known.status, known.text, values, { code, choices });
      }
      if (known) return refuseAsk(known.status, known.text, values, { code });
      return refuseAsk(500, extractGqlError(e, t('question.ask.refusal.generic', 'The question could not be asked.'), [], { transport: 'fallback' }), values);
    }
    // Back to the view the person was on (as the setup form does, portal#3334): the list now shows the question and its log. `asked=1` lets
    // the page say it was asked, and that the view's filter may hide it (#3793); no link on the page carries it on.
    const back = questionsHref(`/app/apps/${params.appId}/questions`, parseQuestionsFilter(url.searchParams).filter);
    throw redirect(303, `${back}${back.includes('?') ? '&' : '?'}asked=1`);
  },

  /**
   * portal#3756: replace the App's one list of default deciders (1 to 20 people, with a reason). The server decides who may: it is the
   * gate, and its refusal is shown. What the portal checks is only the bounds the server states.
   */
  setAppDeciders: async ({ request, params, locals, url }) => {
    if (!locals.token) throw redirect(303, signinRedirectFor(url));
    const form = await request.formData();
    const deciders = [...new Set(form.getAll('deciders').filter((v): v is string => typeof v === 'string' && v !== ''))];
    const reason = text(form, 'reason');
    // A refusal hands back what was chosen and typed, so the form reopens with it instead of resetting.
    const bad = (status: number, error: string) => fail(status, { appDeciders: { error, values: { deciders, reason } } });
    if (locals.impersonation) return bad(403, questionSettingsRefusal('QUESTION_IMPERSONATION_REFUSED')!.text);
    if (deciders.length < 1 || deciders.length > DECIDERS_MAX) {
      return bad(400, t('app.questions.deciders.bounds', 'Choose between 1 and {max} people.', { max: DECIDERS_MAX }));
    }
    if (reason.trim() === '') return bad(400, t('app.questions.deciders.reason-needed', 'Say why you are changing it.'));
    try {
      await gqlClient(locals.token).request(SET_APP_QUESTION_DECIDERS_MUTATION, { appRef: params.appId, deciders, reason });
    } catch (e) {
      const known = questionSettingsRefusal(extractGqlErrorCode(e));
      if (known) return bad(known.status, known.text);
      return bad(500, extractGqlError(e, t('app.questions.deciders.failed', 'Not saved. Try again.'), [], { transport: 'fallback' }));
    }
    return { appDeciders: { ok: true } };
  },

  /** portal#3756: rename a log at the revision the page showed; a changed revision says so and asks for a reload. */
  renameLog: async ({ request, locals, url }) => {
    if (!locals.token) throw redirect(303, signinRedirectFor(url));
    const form = await request.formData();
    const logRef = text(form, 'logRef');
    const name = text(form, 'name').trim();
    const reason = text(form, 'reason');
    // `conflict`: the revision the form held is stale. The page then reloads with the log as it is now, so the fresh revision and the
    // other person's name are in the page, and the form keeps what was typed, to be saved again over it (portal#3775).
    const bad = (status: number, error: string, conflict = false) => fail(status, { renameLog: { logRef, error, conflict, values: { name, reason } } });
    if (locals.impersonation) return bad(403, questionSettingsRefusal('QUESTION_IMPERSONATION_REFUSED')!.text);
    const revision = text(form, 'revision');
    if (name === '' || name.length > NAME_MAX || name.includes('\n')) {
      return bad(400, t('app.questions.rename.name-invalid', 'Give it a name of one line, up to {max} characters.', { max: NAME_MAX }));
    }
    if (reason.trim() === '') return bad(400, t('app.questions.deciders.reason-needed', 'Say why you are changing it.'));
    if (logRef === '' || !/^\d+$/.test(revision)) return bad(400, questionSettingsRefusal('QUESTION_INVALID')!.text);
    try {
      await gqlClient(locals.token).request(RENAME_QUESTION_LOG_MUTATION, { logRef, name, reason, expectedRevision: Number(revision) });
    } catch (e) {
      const code = extractGqlErrorCode(e);
      const known = questionRenameRefusal(code);
      if (known) return bad(known.status, known.text, code === 'NODE_WRITE_CONFLICT');
      return bad(500, extractGqlError(e, t('app.questions.rename.failed', 'Not renamed. Try again.'), [], { transport: 'fallback' }));
    }
    return { renameLog: { ok: true, logRef } };
  },

  /**
   * Set up the App's question log. The server decides who may (a manager of the memory, or an owner-role member of its App):
   * the portal does not guess, it shows the typed refusal. What it checks itself is that the memory and the deciders are ones the form
   * offered, so a crafted POST cannot name anything else.
   */
  createQuestionLog: async ({ request, params, locals, url }) => {
    if (!locals.token) throw redirect(303, signinRedirectFor(url));
    if (locals.impersonation) {
      return refuse(403, t('app.questions.setup.impersonating', 'Questions cannot be set up while impersonating.'));
    }
    const viewer = viewerOf(locals);
    if (!viewer.id) return refuse(400, t('question.log.refusal.invalid', 'Choose a memory and at least one person who decides.'));
    const client = gqlClient(locals.token);
    const [scope, candidates, appDeciders] = await Promise.all([readAppMemoryScope(client, params.appId), loadWriteCandidates(client, params.appId), readAppQuestionDeciders(client, params.appId)]);
    // portal#3756: once the App has its one list, the log takes it and the form names no deciders.
    const appWide = appDeciders.kind === 'ok' && appDeciders.deciders !== null;
    const formData = await request.formData();
    const submitted = submittedOf(formData);
    // A form that named no deciders because the list could not be read, when the re-read fails too, is a could-not-load, never "choose a
    // person" (portal#3775). One that did name deciders (the page read no list) still goes on with them, as before.
    if (appDeciders.kind === 'failed' && submitted.deciders.length === 0) {
      return refuse(503, t('app.questions.setup.deciders-failed', 'Couldn’t load the App’s default deciders. Reload to try again.'), submitted);
    }
    // #3793: a form that went out while the PAGE could not read the list (no deciders field, a marker instead), and the list now reads as none:
    // there is no field to fix and nothing was chosen, so say that, and that a reload brings the field. Not "choose a person", which it never offered.
    if (formData.get('decidersUnread') === '1' && submitted.deciders.length === 0 && appDeciders.kind === 'ok' && appDeciders.deciders === null) {
      return refuse(409, t('app.questions.setup.deciders-unread', 'The page couldn’t load the App’s default deciders when it opened. Reload the page, then choose who decides.'), submitted);
    }
    // An unreadable scope is a load failure, never "no memory was offered": the person's choice may well be valid.
    const offered = setupMemoryChoices(scope);
    if (offered === null) return refuse(503, t('app.questions.setup.memories-failed', 'Couldn’t load the App’s memories. Reload to try again.'), submitted);
    const choices = setupDeciderChoices({ people: candidates.people, withheld: candidates.peopleWithheld === true, failed: candidates.peopleFailed === true }, { id: viewer.id, name: viewer.name });
    // With the App's own list the form names no deciders, so only the memory is checked.
    const memoryId = formData.get('memoryId');
    const parsed = appWide
      ? (typeof memoryId === 'string' && offered.some((m) => m.id === memoryId) ? { ok: true as const, memoryRef: memoryId, deciders: [] as string[] } : { ok: false as const })
      : parseSetupForm(formData, offered, choices);
    if (!parsed.ok) return refuse(400, t('question.log.refusal.invalid', 'Choose a memory and at least one person who decides.'), submitted);
    try {
      await client.request(CREATE_QUESTION_LOG_MUTATION, { memoryRef: parsed.memoryRef, loc: LOG_LOC, name: LOG_NAME, ...(appWide ? {} : { defaultDeciders: parsed.deciders }) });
    } catch (e) {
      const code = extractGqlErrorCode(e);
      const known = questionLogRefusal(code);
      // "Choose another memory" is a dead end when this App offers only one: say there is no other.
      if (known && code === 'QUESTION_LOG_EXISTS' && offered.length === 1) {
        return refuse(known.status, t('question.log.refusal.exists-only', "That memory already has, or once had, a node at 'questions', and this form offers no other memory."), submitted);
      }
      if (known) return refuse(known.status, known.text, submitted);
      return refuse(500, extractGqlError(e, t('question.log.refusal.generic', 'The question log could not be set up.'), [], { transport: 'fallback' }), submitted);
    }
    // portal#3334: back to the view the person was on. Only the view's own parameters, re-written by the loader's parser; the path
    // comes from the route parameter, never from the query.
    throw redirect(303, questionsHref(`/app/apps/${params.appId}/questions`, parseQuestionsFilter(url.searchParams).filter));
  },
};
