/**
 * portal#3761 — the App's first question, asked by App (amalit-server#9706). The loader only reads (gate condition 1), the action names
 * exactly one of logRef and appRef (condition 2), the server's refusal is the gate and is shown in words (conditions 3 and 4), and a
 * successful ask lands back on the list (condition 5).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AGENT_TASKS_APP_QUERY,
  APP_PEOPLE_QUERY,
  APP_QUESTIONS_QUERY,
  APP_QUESTION_LOGS_QUERY,
  APP_QUESTIONS_SHARED_MEMORY_QUERY,
  ASK_QUESTION_MUTATION,
  TEAM_ROSTER_QUERY,
} from '$lib/server/queries';
import { APP_MEMORY_SCOPE_QUERY } from '../app-memories';
import { askRefusal } from '$lib/questions/refusal';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

const app = { id: 'app-1', name: 'Team', urn: 'ama:app:acme.com:team', organizationId: null };
const shared = { id: 'm1', urn: 'ama:mem:acme.com:team', name: 'Team' };
const gqlError = (code: string, extra: Record<string, unknown> = {}) => ({ response: { errors: [{ message: code, extensions: { code, ...extra } }] } });
const scopeRow = (viewerCanWrite = true) => ({ memoryId: 'm1', memoryUrn: shared.urn, name: 'Team', class: 'app', viewerCanWrite, sources: [{ kind: 'TEAM_SPACE', agentId: null }] });
const logRow = (over: Record<string, unknown> = {}) => ({ id: 'l1', urn: 'ama:node:acme.com:team:decisions', name: 'Decisions', loc: 'decisions', memoryId: 'm1', prefix: 'D', portalUrl: null, revSeq: 1, defaultDeciders: [], eligibleDeciders: [], ...over });

type Serve = { logs: unknown[]; scope: unknown[]; shared: unknown; askError: unknown; logsError: unknown; sharedError: unknown };
let s: Serve;

beforeEach(() => {
  request.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  s = { logs: [], scope: [scopeRow()], shared, askError: null, logsError: null, sharedError: null };
  request.mockImplementation(async (q: string) => {
    if (q === AGENT_TASKS_APP_QUERY) return { app };
    if (q === APP_QUESTIONS_QUERY) return { questions: { total: 0, items: [] } };
    if (q === APP_QUESTION_LOGS_QUERY) { if (s.logsError) throw s.logsError; return { questionLogsPage: { items: s.logs, total: s.logs.length, hasMore: false } }; }
    if (q === APP_MEMORY_SCOPE_QUERY) return { appMemoryScope: { items: s.scope, total: s.scope.length } };
    if (q === APP_QUESTIONS_SHARED_MEMORY_QUERY) { if (s.sharedError) throw s.sharedError; return { app: { id: 'app-1', sharedMemory: s.shared } }; }
    if (q === TEAM_ROSTER_QUERY) return { teamRoster: { workers: [] } };
    if (q === APP_PEOPLE_QUERY) return { app: { id: 'app-1', members: [] } };
    if (q === ASK_QUESTION_MUTATION) { if (s.askError) throw s.askError; return { askQuestion: { id: 'q1', code: 'Q-1', urn: 'ama:node:acme.com:team:questions:Q-1', portalUrl: null } }; }
    throw new Error(`unexpected query ${q.slice(0, 40)}`);
  });
});

const asks = () => request.mock.calls.filter((c) => c[0] === ASK_QUESTION_MUTATION);
const mutations = () => request.mock.calls.filter((c) => /^\s*mutation\b/.test(String(c[0])));
const outcome = async (p: Promise<unknown>): Promise<{ returned?: any; thrown?: any }> => p.then((v) => ({ returned: v as any }), (e) => ({ thrown: e as any }));

async function loadPage(locals: Record<string, unknown> = {}, search = '') {
  const { load } = await import('./+page.server');
  return (await load({
    params: { appId: 'app-1' },
    parent: async () => ({}),
    locals: { token: 'tok', user: { id: 'u1', name: 'Ada' }, impersonation: null, ...locals },
    url: new URL(`http://localhost/app/apps/app-1/questions${search}`),
  } as never)) as Record<string, any>;
}

async function ask(fields: Record<string, string>, locals: Record<string, unknown> = {}, search = '') {
  const { actions } = await import('./+page.server');
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return (actions as any).askQuestion({
    request: new Request('http://localhost/app/apps/app-1/questions', { method: 'POST', body }),
    params: { appId: 'app-1' },
    locals: { token: 'tok', user: { id: 'u1', name: 'Ada' }, impersonation: null, ...locals },
    url: new URL(`http://localhost/app/apps/app-1/questions${search}`),
  });
}

describe('opening the empty page (condition 1)', () => {
  it('only reads: no mutation runs on load, so no log and no list of deciders is made', async () => {
    const data = await loadPage();
    expect(mutations()).toEqual([]);
    expect(data.ask).toEqual({ memory: shared });
  });

  it('does not offer the ask to someone the scope says cannot write the shared memory', async () => {
    s.scope = [scopeRow(false)];
    expect((await loadPage()).ask).toBeNull();
  });

  it('does not offer the ask when the App has no shared memory the viewer can read', async () => {
    s.shared = null;
    expect((await loadPage()).ask).toBeNull();
  });

  it('offers the ask when the shared memory read failed: a failure is not “no shared memory” (no silent catch)', async () => {
    s.sharedError = new Error('network');
    expect((await loadPage()).ask).toEqual({ memory: null });
  });

  it('does not read the shared memory at all once the App has a log', async () => {
    s.logs = [logRow({ loc: 'questions', name: 'Questions' })];
    const data = await loadPage();
    expect(data.ask).toBeNull();
    expect(request.mock.calls.some((c) => c[0] === APP_QUESTIONS_SHARED_MEMORY_QUERY)).toBe(false);
  });
});

describe('what the ask sends (condition 2)', () => {
  it('asks by App: appRef only, never logRef, then goes back to the list', async () => {
    const r = await outcome(ask({ title: 'Ship on Friday?', background: 'The release is ready.' }));
    expect(asks()).toHaveLength(1);
    expect(asks()[0][1]).toEqual({ appRef: 'app-1', input: { title: 'Ship on Friday?', background: 'The release is ready.' } });
    expect(r.thrown).toMatchObject({ status: 303, location: '/app/apps/app-1/questions?asked=1' });
  });

  it('keeps the view the person was on when it goes back (condition 5)', async () => {
    const r = await outcome(ask({ title: 'Ship?' }, {}, '?status=all&assignee=all'));
    expect(r.thrown).toMatchObject({ status: 303, location: '/app/apps/app-1/questions?status=all&assignee=all&asked=1' });
  });

  it('asks in the chosen log by its URN in the shared memory: logRef only, never appRef', async () => {
    await outcome(ask({ title: 'Ship?', logLoc: 'decisions' }));
    expect(asks()).toHaveLength(1);
    expect(asks()[0][1]).toEqual({ logRef: 'ama:node:acme.com:team:decisions', input: { title: 'Ship?' } });
  });

  it('asks in the chosen log even when the App’s own log read does not list it: the server decides, not that read (#3768 BLIND)', async () => {
    // The page offering the ask had an empty log read; the server counted a log it omits. Before, every re-ask was refused here.
    s.logs = [];
    await outcome(ask({ title: 'Ship?', logLoc: 'decisions' }));
    expect(asks()[0][1]).toEqual({ logRef: 'ama:node:acme.com:team:decisions', input: { title: 'Ship?' } });
    expect(request.mock.calls.some((c) => c[0] === APP_QUESTION_LOGS_QUERY)).toBe(false);
  });

  it('refuses a chosen loc that could not be a log’s, and asks nothing', async () => {
    const r = await outcome(ask({ title: 'Ship?', logLoc: 'a::b' }));
    expect(asks()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 404, data: { ask: { values: { title: 'Ship?' } } } });
  });

  it('when the shared memory cannot be read, says the chosen log could not be checked, and asks nothing', async () => {
    s.sharedError = new Error('network');
    const r = await outcome(ask({ title: 'Ship?', logLoc: 'decisions' }));
    expect(asks()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 503 });
    expect(r.returned.data.ask.error).toContain('Couldn’t check');
  });

  it('when the App has no shared memory any more, says so, and asks nothing', async () => {
    s.shared = null;
    const r = await outcome(ask({ title: 'Ship?', logLoc: 'decisions' }));
    expect(asks()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 409, data: { ask: { code: 'QUESTION_APP_NO_SHARED_MEMORY' } } });
  });

  it('refuses an invalid title with the values handed back, and asks nothing', async () => {
    const r = await outcome(ask({ title: '  ', background: 'kept' }));
    expect(asks()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 400, data: { ask: { values: { title: '  ', background: 'kept' } } } });
  });

  it('refuses while impersonating without calling the server', async () => {
    const r = await outcome(ask({ title: 'Ship?' }, { impersonation: { userId: 'u2' } }));
    expect(asks()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 403 });
  });
});

describe('the server’s refusal, in words (conditions 3 and 4)', () => {
  // #3793: each expected text is written out here, so a change to the portal's own words fails this test rather than following it.
  it.each([
    ['QUESTION_FORBIDDEN', 403, 'You need write access to the App’s shared memory to ask here.'],
    ['QUESTION_NO_DECIDERS', 409, 'No one is chosen to decide this App’s questions, and the App has no owner who could. A manager of the App must choose who decides first.'],
    ['QUESTION_APP_NO_SHARED_MEMORY', 409, 'This App has no shared memory to hold its questions. A manager of the App must give it one first.'],
    ['QUESTION_LOG_EXISTS', 409, 'The place for the App’s question log in its shared memory is already taken, so the first question cannot start one there. A manager of that memory must clear it first.'],
    ['QUESTION_LOG_NOT_FOUND', 404, 'That couldn’t be found, or you can no longer read it.'],
  ])(
    '%s is shown in the portal’s own words, with the values kept',
    async (code, status, text) => {
      s.askError = gqlError(code);
      const r = await outcome(ask({ title: 'Ship?', background: 'Why' }));
      expect(r.returned).toMatchObject({ status, data: { ask: { error: text, code, values: { title: 'Ship?', background: 'Why' } } } });
    },
  );

  it('QUESTION_LOG_NOT_FOUND, an outsider’s answer, reads the same as any other miss: no new oracle', () => {
    expect(askRefusal('QUESTION_LOG_NOT_FOUND')!.text).toBe(askRefusal('QUESTION_NOT_FOUND')!.text);
  });

  it('QUESTION_LOG_AMBIGUOUS lists the logs to choose from, with their URNs in the shared memory', async () => {
    s.askError = gqlError('QUESTION_LOG_AMBIGUOUS', { logs: [{ loc: 'decisions', name: 'Decisions' }] });
    const r = await outcome(ask({ title: 'Ship?' }));
    expect(r.returned).toMatchObject({
      status: 409,
      data: { ask: { code: 'QUESTION_LOG_AMBIGUOUS', choices: [{ loc: 'decisions', name: 'Decisions', urn: 'ama:node:acme.com:team:decisions' }], values: { title: 'Ship?' } } },
    });
    expect(r.returned.data.ask.error).toBe(askRefusal('QUESTION_LOG_AMBIGUOUS')!.text);
  });

  it('QUESTION_LOG_AMBIGUOUS with no usable list says there is none to choose, not “Choose”, and names the shared memory (#3768 BLIND)', async () => {
    s.askError = gqlError('QUESTION_LOG_AMBIGUOUS');
    const r = await outcome(ask({ title: 'Ship?' }));
    expect(r.returned).toMatchObject({ status: 409, data: { ask: { code: 'QUESTION_LOG_AMBIGUOUS', choices: [], memoryId: 'm1', values: { title: 'Ship?' } } } });
    expect(r.returned.data.ask.error).not.toBe(askRefusal('QUESTION_LOG_AMBIGUOUS')!.text);
    expect(r.returned.data.ask.error).not.toMatch(/Choose/);
  });

  it('an unknown code falls back to the generic text, never the server’s message', async () => {
    s.askError = gqlError('SOMETHING_NEW');
    const r = await outcome(ask({ title: 'Ship?' }));
    expect(r.returned.status).toBe(500);
    expect(r.returned.data.ask.error).not.toContain('SOMETHING_NEW');
  });
});

describe('#3793 item 4: what the ask answers in words', () => {
  it('over-long Details has its own message, not the title’s, and keeps what was typed', async () => {
    const background = 'x'.repeat(20_001);
    const r = await outcome(ask({ title: 'Ship?', background }));
    expect(asks()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 400, data: { ask: { error: 'The details are too long. Write at most 20,000 characters.', values: { title: 'Ship?', background } } } });
  });
  it('a title over 300 characters or with a line break keeps the title’s message', async () => {
    for (const title of ['x'.repeat(301), 'one\ntwo']) {
      const r = await outcome(ask({ title }));
      expect(r.returned).toMatchObject({ status: 400, data: { ask: { error: 'Write the question on one line, in at most 300 characters.' } } });
    }
  });
  it('a title and Details both too long names the title first', async () => {
    const r = await outcome(ask({ title: 'x'.repeat(301), background: 'y'.repeat(20_001) }));
    expect(r.returned.data.ask.error).toBe('Write the question on one line, in at most 300 characters.');
  });
  it('the page after a successful ask says so: the loader reads asked=1 as justAsked, and only that', async () => {
    expect((await loadPage({}, '?asked=1')).justAsked).toBe(true);
    expect((await loadPage()).justAsked).toBe(false);
    expect((await loadPage({}, '?asked=2')).justAsked).toBe(false);
  });
});
